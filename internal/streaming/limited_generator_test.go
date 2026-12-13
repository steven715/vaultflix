package streaming

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

// blockingGenerator 記錄同時在跑的 Generate 數,直到 release 關閉才返回。
type blockingGenerator struct {
	mu      sync.Mutex
	running int
	peak    int
	entered chan struct{}
	release chan struct{}
}

func newBlockingGenerator() *blockingGenerator {
	return &blockingGenerator{entered: make(chan struct{}, 10), release: make(chan struct{})}
}

func (g *blockingGenerator) Generate(context.Context, string, string, float64, float64) error {
	g.mu.Lock()
	g.running++
	g.peak = max(g.peak, g.running)
	g.mu.Unlock()
	g.entered <- struct{}{}
	<-g.release
	g.mu.Lock()
	g.running--
	g.mu.Unlock()
	return nil
}

func waitEntered(t *testing.T, g *blockingGenerator, n int) {
	t.Helper()
	for range n {
		select {
		case <-g.entered:
		case <-time.After(2 * time.Second):
			t.Fatalf("expected %d Generate calls to start", n)
		}
	}
}

func TestLimitedGenerator_RunsAtMostLimitConcurrently(t *testing.T) {
	inner := newBlockingGenerator()
	gen := NewLimitedGenerator(inner, 2)

	var wg sync.WaitGroup
	for range 3 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := gen.Generate(context.Background(), "in", "out", 0, 6); err != nil {
				t.Errorf("Generate: %v", err)
			}
		}()
	}

	waitEntered(t, inner, 2)
	select {
	case <-inner.entered:
		t.Fatal("third Generate started while two were running; limit is 2")
	case <-time.After(100 * time.Millisecond):
	}

	close(inner.release) // 前兩個完成,第三個拿到名額
	waitEntered(t, inner, 1)
	wg.Wait()
	if inner.peak != 2 {
		t.Errorf("peak concurrent Generate = %d, want 2", inner.peak)
	}
}

func TestLimitedGenerator_WaitingCallReturnsWhenContextIsCancelled(t *testing.T) {
	inner := newBlockingGenerator()
	defer close(inner.release)
	gen := NewLimitedGenerator(inner, 1)

	go func() { _ = gen.Generate(context.Background(), "in", "out", 0, 6) }()
	waitEntered(t, inner, 1)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- gen.Generate(ctx, "in", "out", 6, 6) }()
	cancel()

	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("err = %v, want context.Canceled", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("waiting Generate did not return after its context was cancelled")
	}
}
