package media

import (
	"context"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"runtime/pprof"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"umineko_city_of_books/internal/bounds"
	"umineko_city_of_books/internal/logger"
)

const (
	defaultWorkers  = 4
	defaultQueueCap = 256
	ffmpegCRF       = "28"
	imageJobTimeout = 2 * time.Minute
	videoJobTimeout = 10 * time.Minute
)

type (
	JobType int

	Job struct {
		Type          JobType
		InputPath     string
		MaxWidth      int
		MaxHeight     int
		Quality       int
		SquareCrop    bool
		MaxPixels     int
		Callback      func(outputPath string)
		ErrorCallback func(err error)
	}

	Processor struct {
		jobs    chan Job
		quit    chan struct{}
		wg      sync.WaitGroup
		closing atomic.Bool
		threads int
	}
)

const (
	JobImage JobType = iota
	JobVideo
	JobThumbnail
)

func NewProcessor(workers int) *Processor {
	if workers <= 0 {
		workers = defaultWorkers
	}

	p := &Processor{
		jobs:    make(chan Job, defaultQueueCap),
		quit:    make(chan struct{}),
		threads: max(1, runtime.GOMAXPROCS(0)/workers),
	}

	p.wg.Add(workers)
	for i := range workers {
		labels := pprof.Labels("pool", "media", "worker", strconv.Itoa(i))

		go pprof.Do(context.Background(), labels, func(context.Context) {
			p.worker(i)
		})
	}

	logger.Log.Info().Int("workers", workers).Msg("media processor started")
	return p
}

func (p *Processor) Enqueue(job Job) {
	if p.closing.Load() {
		logger.Log.Warn().Str("path", job.InputPath).Msg("media processor is shutting down, rejecting job")
		if job.ErrorCallback != nil {
			job.ErrorCallback(ErrShuttingDown)
		}

		return
	}

	select {
	case p.jobs <- job:
	default:
		logger.Log.Warn().Str("path", job.InputPath).Msg("media processor queue full, dropping job")
		if job.ErrorCallback != nil {
			job.ErrorCallback(fmt.Errorf("media processor queue full"))
		}
	}
}

func (p *Processor) worker(id int) {
	defer p.wg.Done()

	for {
		select {
		case <-p.quit:
			return
		default:
		}

		select {
		case <-p.quit:
			return
		case job := <-p.jobs:
			p.run(id, job)
		}
	}
}

func (p *Processor) run(id int, job Job) {
	var outputPath string
	var err error

	switch job.Type {
	case JobImage:
		outputPath, err = encodeImage(job)
	case JobVideo:
		outputPath, err = encodeVideo(job, p.threads)
	case JobThumbnail:
		outputPath, err = generateThumbnail(job, p.threads)
	}

	if err != nil {
		logger.Log.Error().Err(err).Int("worker", id).Str("input", job.InputPath).Msg("media encoding failed")
		if job.ErrorCallback != nil {
			job.ErrorCallback(err)
		}

		return
	}

	if job.Callback != nil {
		job.Callback(outputPath)
	}

	logger.Log.Debug().Int("worker", id).Str("output", outputPath).Msg("media encoding complete")
}

func (p *Processor) Shutdown(ctx context.Context) error {
	if !p.closing.CompareAndSwap(false, true) {
		return nil
	}

	close(p.quit)

	done := make(chan struct{})
	go func() {
		p.wg.Wait()
		close(done)
	}()

	select {
	case <-done:
		logger.Ctx(ctx).Info().Int("abandoned", len(p.jobs)).Msg("media processor drained")
		p.failPending()

		return nil
	case <-ctx.Done():
		logger.Ctx(ctx).Warn().Int("abandoned", len(p.jobs)).Msg("media processor drain timed out, encoding jobs were cut short")
		p.failPending()

		return ctx.Err()
	}
}

func (p *Processor) failPending() {
	for {
		select {
		case job := <-p.jobs:
			logger.Log.Warn().Str("path", job.InputPath).Msg("media job abandoned at shutdown")
			if job.ErrorCallback != nil {
				job.ErrorCallback(ErrShuttingDown)
			}
		default:
			return
		}
	}
}

func encodeImage(job Job) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), imageJobTimeout)
	defer cancel()

	return EncodeWebP(ctx, job.InputPath, WebPOptions{
		MaxWidth:   job.MaxWidth,
		MaxHeight:  job.MaxHeight,
		Quality:    job.Quality,
		SquareCrop: job.SquareCrop,
	})
}

func decodeLimits(maxPixels, threads int) []string {
	if maxPixels <= 0 {
		maxPixels = bounds.FallbackMaxImagePixels
	}

	return []string{"-threads", strconv.Itoa(threads), "-max_pixels", strconv.Itoa(min(maxPixels, math.MaxInt32))}
}

func transparencyArgs(ctx context.Context, videoPath string, limits []string) ([]string, error) {
	if !strings.HasSuffix(strings.ToLower(videoPath), ".webm") {
		return nil, nil
	}

	args := slices.Concat(limits, []string{
		"-v", "error",
		"-select_streams", "v:0",
		"-show_entries", "stream_tags=alpha_mode,ALPHA_MODE",
		"-of", "default=noprint_wrappers=1:nokey=1",
		videoPath,
	})

	cmd := exec.CommandContext(ctx, "ffprobe", args...)
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("ffprobe transparency: %w", err)
	}

	if strings.TrimSpace(string(out)) != "1" {
		return nil, nil
	}

	return []string{"-metadata:s:v:0", "alpha_mode=1"}, nil
}

func stripVideoMetadata(job Job, threads int) (string, error) {
	videoPath := job.InputPath
	tmpOutput := replaceExt(videoPath, ".tmp"+filepath.Ext(videoPath))
	limits := decodeLimits(job.MaxPixels, threads)

	ctx, cancel := context.WithTimeout(context.Background(), videoJobTimeout)
	defer cancel()

	transparency, err := transparencyArgs(ctx, videoPath, limits)
	if err != nil {
		return "", err
	}

	args := slices.Concat(limits, []string{
		"-i", videoPath,
		"-map", "0:V",
		"-map", "0:a?",
		"-map", "0:s?",
		"-map_metadata", "-1",
		"-map_chapters", "-1",
	}, transparency, []string{
		"-c", "copy",
		"-movflags", "+faststart",
		"-y",
		tmpOutput,
	})

	cmd := exec.CommandContext(ctx, "ffmpeg", args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		_ = os.Remove(tmpOutput)

		return "", fmt.Errorf("ffmpeg strip metadata: %w: %s", err, string(out))
	}

	if err := os.Rename(tmpOutput, videoPath); err != nil {
		_ = os.Remove(tmpOutput)

		return "", fmt.Errorf("rename output: %w", err)
	}

	return videoPath, nil
}

func encodeVideo(job Job, threads int) (string, error) {
	inputPath := job.InputPath

	if strings.HasSuffix(strings.ToLower(inputPath), ".webm") {
		return stripVideoMetadata(job, threads)
	}

	outputPath := replaceExt(inputPath, ".mp4")
	if inputPath == outputPath {
		return stripVideoMetadata(job, threads)
	}

	tmpOutput := replaceExt(outputPath, ".tmp.mp4")

	ctx, cancel := context.WithTimeout(context.Background(), videoJobTimeout)
	defer cancel()

	args := slices.Concat(decodeLimits(job.MaxPixels, threads), []string{
		"-i", inputPath,
		"-threads", strconv.Itoa(threads),
		"-map_metadata", "-1",
		"-map_chapters", "-1",
		"-c:v", "libx264",
		"-preset", "medium",
		"-crf", ffmpegCRF,
		"-c:a", "aac",
		"-b:a", "128k",
		"-movflags", "+faststart",
		"-y",
		tmpOutput,
	})

	cmd := exec.CommandContext(ctx, "ffmpeg", args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		_ = os.Remove(tmpOutput)
		return "", fmt.Errorf("ffmpeg: %w: %s", err, string(out))
	}

	if err := os.Rename(tmpOutput, outputPath); err != nil {
		_ = os.Remove(tmpOutput)

		return "", fmt.Errorf("rename output: %w", err)
	}

	return outputPath, nil
}
