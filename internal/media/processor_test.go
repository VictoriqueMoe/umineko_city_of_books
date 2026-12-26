package media

import (
	"bytes"
	"context"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"umineko_city_of_books/internal/bounds"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNewProcessor_SharesTheCoresBetweenItsWorkers(t *testing.T) {
	tests := []struct {
		name    string
		workers int
		want    int
	}{
		{name: "one worker gets every core", workers: 1, want: runtime.GOMAXPROCS(0)},
		{name: "more workers than cores still get a thread each", workers: runtime.GOMAXPROCS(0) + 1, want: 1},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			// when
			p := NewProcessor(tc.workers)
			t.Cleanup(func() {
				require.NoError(t, p.Shutdown(context.Background()))
			})

			// then
			assert.Equal(t, tc.want, p.threads)
		})
	}
}

func TestDecodeLimits(t *testing.T) {
	tests := []struct {
		name      string
		maxPixels int
		want      []string
	}{
		{name: "the configured limit is passed through", maxPixels: 5000, want: []string{"-threads", "4", "-max_pixels", "5000"}},
		{name: "an unset limit uses the fallback", maxPixels: 0, want: []string{"-threads", "4", "-max_pixels", strconv.Itoa(bounds.FallbackMaxImagePixels)}},
		{name: "a limit above what ffmpeg accepts is clamped", maxPixels: math.MaxInt32 + 1, want: []string{"-threads", "4", "-max_pixels", strconv.Itoa(math.MaxInt32)}},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			// when
			got := decodeLimits(tc.maxPixels, 4)

			// then
			assert.Equal(t, tc.want, got)
		})
	}
}

func TestEncodeVideo_RemovesHiddenInfo(t *testing.T) {
	for _, bin := range []string{"ffmpeg", "ffprobe"} {
		if _, err := exec.LookPath(bin); err != nil {
			t.Skipf("%s not installed", bin)
		}
	}

	tests := []struct {
		name      string
		file      string
		codec     []string
		wantFile  string
		wantAlpha bool
	}{
		{name: "an mp4 keeps its name", file: "clip.mp4", codec: []string{"-c:v", "libx264"}, wantFile: "clip.mp4"},
		{name: "a mov becomes an mp4", file: "clip.mov", codec: []string{"-c:v", "libx264"}, wantFile: "clip.mp4"},
		{name: "a webm keeps its name", file: "clip.webm", codec: []string{"-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p"}, wantFile: "clip.webm"},
		{name: "a transparent webm stays transparent", file: "clip.webm", codec: []string{"-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p"}, wantFile: "clip.webm", wantAlpha: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			// given a video that says where it was filmed
			dir := t.TempDir()
			input := filepath.Join(dir, tc.file)
			args := slices.Concat(
				[]string{"-f", "lavfi", "-i", "color=red:s=64x64:d=0.2,format=yuva420p"},
				tc.codec,
				[]string{"-metadata", "location=+51.0000-001.0000/", "-metadata", "title=private", "-metadata:s:v:0", "title=private", "-metadata:s:v:0", "custom=private", input},
			)
			out, err := exec.Command("ffmpeg", args...).CombinedOutput()
			require.NoError(t, err, string(out))
			require.Contains(t, videoTags(t, input), "+51.0000-001.0000/")

			// when
			got, err := encodeVideo(Job{InputPath: input}, 1)

			// then
			require.NoError(t, err)
			assert.Equal(t, filepath.Join(dir, tc.wantFile), got)

			tags := videoTags(t, got)
			assert.NotContains(t, tags, "51.0000")
			assert.NotContains(t, tags, "private")
			assert.Equal(t, tc.wantAlpha, strings.Contains(strings.ToLower(tags), "alpha_mode=1"))
		})
	}
}

func TestEncodeVideo_KeepsRotation(t *testing.T) {
	for _, bin := range []string{"ffmpeg", "ffprobe"} {
		if _, err := exec.LookPath(bin); err != nil {
			t.Skipf("%s not installed", bin)
		}
	}

	tests := []struct {
		name  string
		file  string
		codec string
	}{
		{name: "mp4", file: "clip.mp4", codec: "libx264"},
		{name: "webm", file: "clip.webm", codec: "libvpx-vp9"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			// given a video filmed with the phone on its side
			dir := t.TempDir()
			upright := filepath.Join(dir, "upright-"+tc.file)
			input := filepath.Join(dir, tc.file)

			out, err := exec.Command("ffmpeg", "-f", "lavfi", "-i", "color=red:s=64x32:d=0.2", "-c:v", tc.codec, upright).CombinedOutput()
			require.NoError(t, err, string(out))
			out, err = exec.Command("ffmpeg", "-display_rotation", "90", "-i", upright, "-c", "copy", input).CombinedOutput()
			require.NoError(t, err, string(out))
			require.Contains(t, videoTags(t, input), "rotation=90")

			// when
			got, err := encodeVideo(Job{InputPath: input}, 1)

			// then
			require.NoError(t, err)
			assert.Contains(t, videoTags(t, got), "rotation=90")
		})
	}
}

func TestEncodeVideo_KeepsColour(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}

	// given a phone video whose colour label leaves one value unspecified
	input := filepath.Join(t.TempDir(), "clip.mp4")
	out, err := exec.Command("ffmpeg", "-f", "lavfi", "-i", "color=red:s=64x64:d=0.2",
		"-vf", "setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
		"-c:v", "libx264", "-metadata", "title=private", input).CombinedOutput()
	require.NoError(t, err, string(out))

	complete := []byte("colrnclx\x00\x01\x00\x01\x00\x01\x00")
	partial := []byte("colrnclx\x00\x01\x00\x02\x00\x01\x00")

	video, err := os.ReadFile(input)
	require.NoError(t, err)
	require.Equal(t, 1, bytes.Count(video, complete))
	require.NoError(t, os.WriteFile(input, bytes.Replace(video, complete, partial, 1), 0o600))

	// when
	got, err := encodeVideo(Job{InputPath: input}, 1)

	// then
	require.NoError(t, err)

	stripped, err := os.ReadFile(got)
	require.NoError(t, err)
	assert.Equal(t, 1, bytes.Count(stripped, partial))
	assert.NotContains(t, string(stripped), "private")
}

func videoTags(t *testing.T, path string) string {
	t.Helper()

	out, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "format_tags:stream_tags:stream_side_data=rotation", path).CombinedOutput()
	require.NoError(t, err, string(out))

	return string(out)
}

func TestProcessorShutdown(t *testing.T) {
	tests := []struct {
		name          string
		enqueueBefore bool
		enqueueAfter  bool
		wantReported  int
	}{
		{name: "job still queued when the signal lands is reported", enqueueBefore: true, wantReported: 1},
		{name: "job enqueued after shutdown is rejected", enqueueAfter: true, wantReported: 1},
		{name: "nothing queued drains cleanly", wantReported: 0},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			// given a single worker pinned inside a job, so nothing else can be picked up
			p := NewProcessor(1)
			busy := make(chan struct{})
			release := make(chan struct{})

			p.Enqueue(Job{Type: JobImage, InputPath: "blocker", ErrorCallback: func(error) {
				close(busy)
				<-release
			}})
			<-busy

			var mu sync.Mutex
			var errs []error
			record := func(err error) {
				mu.Lock()
				defer mu.Unlock()
				errs = append(errs, err)
			}

			if tc.enqueueBefore {
				p.Enqueue(Job{Type: JobImage, InputPath: "pending", ErrorCallback: record})
			}

			// when the process is asked to stop while that worker is still busy
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()

			shutdown := make(chan error, 1)
			go func() {
				shutdown <- p.Shutdown(ctx)
			}()

			require.Eventually(t, func() bool {
				select {
				case <-p.quit:
					return true
				default:
					return false
				}
			}, time.Second, time.Millisecond)

			close(release)
			require.NoError(t, <-shutdown)

			if tc.enqueueAfter {
				p.Enqueue(Job{Type: JobImage, InputPath: "late", ErrorCallback: record})
			}

			// then every job that will never run has told its owner so
			mu.Lock()
			defer mu.Unlock()
			assert.Len(t, errs, tc.wantReported)
			for _, err := range errs {
				assert.ErrorIs(t, err, ErrShuttingDown)
			}
		})
	}
}

func TestProcessorShutdownIsIdempotent(t *testing.T) {
	// given an already drained processor
	p := NewProcessor(1)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	require.NoError(t, p.Shutdown(ctx))

	// when it is drained again
	err := p.Shutdown(ctx)

	// then the second call is a no-op rather than a panic on a closed channel
	require.NoError(t, err)
}
