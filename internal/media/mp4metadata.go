package media

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

const (
	mp4HeaderSize     = 8
	mp4LongHeaderSize = 16
	mp4HandlerName    = 24
)

type (
	mp4Box struct {
		kind  string
		start int64
		body  int64
		end   int64
	}

	zeroReader struct{}
)

func (zeroReader) Read(p []byte) (int, error) {
	clear(p)

	return len(p), nil
}

func stripMP4Metadata(path string) error {
	file, err := os.OpenFile(filepath.Clean(path), os.O_RDWR, 0)
	if err != nil {
		return fmt.Errorf("open mp4: %w", err)
	}

	info, err := file.Stat()
	if err != nil {
		return errors.Join(fmt.Errorf("stat mp4: %w", err), file.Close())
	}

	if err := stripMP4Boxes(file, 0, info.Size()); err != nil {
		return errors.Join(fmt.Errorf("strip mp4 metadata: %w", err), file.Close())
	}

	if err := file.Close(); err != nil {
		return fmt.Errorf("close mp4: %w", err)
	}

	return nil
}

func stripMP4Boxes(file *os.File, start, end int64) error {
	for start+mp4HeaderSize <= end {
		box, err := readMP4Box(file, start, end)
		if err != nil {
			return err
		}

		if err := stripMP4Box(file, box); err != nil {
			return fmt.Errorf("%q box at %d: %w", box.kind, box.start, err)
		}

		start = box.end
	}

	return nil
}

func readMP4Box(file *os.File, start, end int64) (mp4Box, error) {
	header := make([]byte, mp4LongHeaderSize)
	if _, err := file.ReadAt(header[:mp4HeaderSize], start); err != nil {
		return mp4Box{}, fmt.Errorf("read box at %d: %w", start, err)
	}

	box := mp4Box{kind: string(header[4:8]), start: start, body: start + mp4HeaderSize}
	size := int64(binary.BigEndian.Uint32(header))

	switch size {
	case 0:
		size = end - start
	case 1:
		if _, err := file.ReadAt(header[mp4HeaderSize:], box.body); err != nil {
			return mp4Box{}, fmt.Errorf("read long box at %d: %w", start, err)
		}

		size = int64(binary.BigEndian.Uint64(header[mp4HeaderSize:]))
		box.body = start + mp4LongHeaderSize
	}

	if box.kind == "mdat" {
		size = min(size, end-start)
	}

	if size < box.body-start || size > end-start {
		return mp4Box{}, fmt.Errorf("box %q at %d has an impossible size of %d", box.kind, start, size)
	}

	box.end = start + size

	return box, nil
}

func stripMP4Box(file *os.File, box mp4Box) error {
	switch box.kind {
	case "moov", "trak", "mdia":
		return stripMP4Boxes(file, box.body, box.end)
	case "udta", "meta", "uuid", "sefd":
		if _, err := file.WriteAt([]byte("free"), box.start+4); err != nil {
			return err
		}

		return zeroFill(file, box.body, box.end)
	case "free", "skip":
		return zeroFill(file, box.body, box.end)
	case "mvhd", "tkhd", "mdhd":
		return clearMP4Dates(file, box)
	case "hdlr":
		return zeroFill(file, box.body+mp4HandlerName, box.end)
	default:
		return nil
	}
}

func clearMP4Dates(file *os.File, box mp4Box) error {
	version := make([]byte, 1)
	if _, err := file.ReadAt(version, box.body); err != nil {
		return err
	}

	dates := box.body + 4
	if version[0] == 1 {
		return zeroFill(file, dates, dates+16)
	}

	return zeroFill(file, dates, dates+8)
}

func zeroFill(file *os.File, start, end int64) error {
	if start >= end {
		return nil
	}

	_, err := io.CopyN(io.NewOffsetWriter(file, start), zeroReader{}, end-start)

	return err
}
