package media

import (
	"context"
	"encoding/binary"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStripWebPMetadata(t *testing.T) {
	if _, err := exec.LookPath("webpmux"); err != nil {
		t.Skip("webpmux not installed")
	}

	model := ifdEntry{tag: 0x0110, dataType: 3, count: 1, value: 7}
	rotated := ifdEntry{tag: orientationTag, dataType: 3, count: 1, value: 6}
	upright := ifdEntry{tag: orientationTag, dataType: 3, count: 1, value: 1}

	tests := []struct {
		name     string
		exif     []byte
		xmp      []byte
		wantExif []byte
	}{
		{name: "nothing to strip"},
		{name: "exif and xmp are removed", exif: tiffBlock(binary.LittleEndian, model), xmp: []byte("<x>private</x>")},
		{name: "xmp alone is removed", xmp: []byte("<x>private</x>")},
		{name: "an upright picture keeps no exif", exif: tiffBlock(binary.BigEndian, model, upright)},
		{name: "only the rotation is kept", exif: tiffBlock(binary.BigEndian, model, rotated), xmp: []byte("<x>private</x>"), wantExif: rotationExif(6)},
		{name: "unreadable exif is removed", exif: []byte("not exif")},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			// given an animated webp with hidden info
			path := writeFixture(t, tinyAnimWebPHex)
			original, err := os.ReadFile(path)
			require.NoError(t, err)
			setWebPChunk(t, path, "exif", tc.exif)
			setWebPChunk(t, path, "xmp", tc.xmp)

			// when
			err = stripWebPMetadata(context.Background(), path)

			// then
			require.NoError(t, err)
			assert.Equal(t, tc.wantExif, webPChunk(t, path, "exif"))
			assert.Nil(t, webPChunk(t, path, "xmp"))

			left, err := os.ReadDir(filepath.Dir(path))
			require.NoError(t, err)
			assert.Len(t, left, 1)

			if tc.wantExif == nil {
				stripped, err := os.ReadFile(path)
				require.NoError(t, err)
				assert.Equal(t, original, stripped)
			}
		})
	}
}

func TestRotationExif(t *testing.T) {
	for orientation := 1; orientation <= maxOrientation; orientation++ {
		// when
		got, err := exifOrientation(rotationExif(orientation))

		// then
		require.NoError(t, err)
		assert.Equal(t, orientation, got)
	}
}

func setWebPChunk(t *testing.T, path string, kind string, data []byte) {
	t.Helper()

	if data == nil {
		return
	}

	chunk := filepath.Join(t.TempDir(), kind)
	require.NoError(t, os.WriteFile(chunk, data, 0o600))

	edited := filepath.Join(t.TempDir(), "edited.webp")
	out, err := exec.Command("webpmux", "-set", kind, chunk, path, "-o", edited).CombinedOutput()
	require.NoError(t, err, string(out))
	require.NoError(t, os.Rename(edited, path))
}

func webPChunk(t *testing.T, path string, kind string) []byte {
	t.Helper()

	chunk := filepath.Join(t.TempDir(), kind)
	found, err := runWebpmux(context.Background(), "-get", kind, path, "-o", chunk)
	require.NoError(t, err)

	if !found {
		return nil
	}

	data, err := os.ReadFile(chunk)
	require.NoError(t, err)

	return data
}
