package media

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStripMP4Metadata(t *testing.T) {
	empty := make([]byte, 6)

	tests := []struct {
		name  string
		given []byte
		want  []byte
	}{
		{
			name:  "the video itself is left alone",
			given: slices.Concat(testMP4Box("ftyp", []byte("isom")), testMP4Box("mdat", []byte("frames"))),
			want:  slices.Concat(testMP4Box("ftyp", []byte("isom")), testMP4Box("mdat", []byte("frames"))),
		},
		{
			name:  "phone details are blanked inside the movie and its tracks",
			given: testMP4Box("moov", slices.Concat(testMP4Box("udta", []byte("secret")), testMP4Box("trak", testMP4Box("meta", []byte("secret"))))),
			want:  testMP4Box("moov", slices.Concat(testMP4Box("free", empty), testMP4Box("trak", testMP4Box("free", empty)))),
		},
		{
			name:  "samsung and adobe details at the end of the file are blanked",
			given: slices.Concat(testMP4Box("sefd", []byte("secret")), testMP4Box("uuid", []byte("secret"))),
			want:  slices.Concat(testMP4Box("free", empty), testMP4Box("free", empty)),
		},
		{
			name:  "a video that was cut short is still stripped",
			given: slices.Concat(testMP4Box("udta", []byte("secret")), []byte("\x00\x00\xff\xffmdatframes")),
			want:  slices.Concat(testMP4Box("free", empty), []byte("\x00\x00\xff\xffmdatframes")),
		},
		{
			name:  "short dates are cleared and the length is kept",
			given: testMP4Box("moov", testMP4Box("mvhd", []byte("\x00\x00\x00\x00CRTDMODFlength"))),
			want:  testMP4Box("moov", testMP4Box("mvhd", []byte("\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00length"))),
		},
		{
			name:  "long dates are cleared and the length is kept",
			given: testMP4Box("moov", testMP4Box("mvhd", slices.Concat([]byte{1, 0, 0, 0}, []byte("CREATED!MODIFIEDlength")))),
			want:  testMP4Box("moov", testMP4Box("mvhd", slices.Concat([]byte{1, 0, 0, 0}, make([]byte, 16), []byte("length")))),
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			// given
			path := filepath.Join(t.TempDir(), "clip.mp4")
			require.NoError(t, os.WriteFile(path, tc.given, 0o600))

			// when
			err := stripMP4Metadata(path)

			// then
			require.NoError(t, err)

			got, err := os.ReadFile(path)
			require.NoError(t, err)
			assert.Equal(t, tc.want, got)
		})
	}
}

func TestStripMP4Metadata_ABoxLargerThanTheFileIsAnError(t *testing.T) {
	// given
	path := filepath.Join(t.TempDir(), "clip.mp4")
	require.NoError(t, os.WriteFile(path, []byte("\x00\x00\xff\xffmoov"), 0o600))

	// when
	err := stripMP4Metadata(path)

	// then
	require.ErrorContains(t, err, "impossible size")
}

func testMP4Box(kind string, body []byte) []byte {
	box := binary.BigEndian.AppendUint32(nil, uint32(mp4HeaderSize+len(body)))

	return slices.Concat(box, []byte(kind), body)
}
