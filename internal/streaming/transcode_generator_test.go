package streaming

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestTranscodeAttemptArgs_SeeksBackByBackoff(t *testing.T) {
	a := transcodeAttempt{inputPath: "/in.wmv", outPath: "/out.ts", start: 316.55, duration: 8.341, backoff: 30}
	args := strings.Join(a.args(), " ")
	if !strings.Contains(args, "-ss 286.550000 -i /in.wmv") {
		t.Errorf("want input seek 30s before start, got: %s", args)
	}
	if !strings.Contains(args, "trim=start=316.550000:end=324.891000") {
		t.Errorf("trim must keep the declared boundary, got: %s", args)
	}
}

func TestRetryLateSegment(t *testing.T) {
	errHard := errors.New("ffmpeg exited 1")
	tests := []struct {
		name      string
		start     float64
		results   map[float64]error // attempt result per backoff; missing = success
		wantTried []float64
		wantErr   error
	}{
		{
			name:      "first attempt lands in time",
			start:     316.55,
			wantTried: []float64{1},
		},
		{
			// wmv2 (ASF): input seek lands one GOP after the target, so the
			// 1s backoff yields a late or empty segment; 30s is far enough.
			name:      "late segment retried with a larger backoff",
			start:     316.55,
			results:   map[float64]error{1: errSegmentLate},
			wantTried: []float64{1, 30},
		},
		{
			name:      "still late after every backoff",
			start:     316.55,
			results:   map[float64]error{1: errSegmentLate, 30: errSegmentLate, 120: errSegmentLate},
			wantTried: []float64{1, 30, 120},
			wantErr:   errSegmentLate,
		},
		{
			name:      "hard error is not retried",
			start:     316.55,
			results:   map[float64]error{1: errHard},
			wantTried: []float64{1},
			wantErr:   errHard,
		},
		{
			// 30s already seeks from 0: a farther backoff cannot change anything.
			name:      "no retry once the seek already starts at 0",
			start:     20,
			results:   map[float64]error{1: errSegmentLate, 30: errSegmentLate},
			wantTried: []float64{1, 30},
			wantErr:   errSegmentLate,
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var tried []float64
			err := retryLateSegment(tc.start, func(backoff float64) error {
				tried = append(tried, backoff)
				return tc.results[backoff]
			})
			if !slices.Equal(tried, tc.wantTried) {
				t.Errorf("tried backoffs %v, want %v", tried, tc.wantTried)
			}
			if !errors.Is(err, tc.wantErr) || (tc.wantErr == nil && err != nil) {
				t.Errorf("err = %v, want %v", err, tc.wantErr)
			}
		})
	}
}

// An empty output is what trim leaves when the input seek overshot the whole
// segment; it must count as late (retryable), not as a probe failure.
func TestVerifyTranscodedStart_EmptyOutputIsLate(t *testing.T) {
	path := filepath.Join(t.TempDir(), "seg00037.ts")
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := verifyTranscodedStart(t.Context(), path, 316.55); !errors.Is(err, errSegmentLate) {
		t.Errorf("err = %v, want errSegmentLate", err)
	}
}
