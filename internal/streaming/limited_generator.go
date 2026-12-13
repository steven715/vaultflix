package streaming

import (
	"context"
	"fmt"
)

// LimitedGenerator 限制內層 SegmentGenerator 同時執行的數量。轉碼一段會吃滿多個
// CPU 核心,不限制時多條串流同時要段就會把整台機器拖慢,連帶每一條都卡。
//
// 名額滿時等待名額,不回錯誤:場景前提是同時串流個位數(ADR-0009),
// 超過上限只該讓產生變慢,不該讓播放失敗。等待只受請求的 ctx 約束(播放器放棄請求);
// 產生本身的逾時由內層 generator 從 ffmpeg 開跑時起算,等待不會吃掉它的預算。
type LimitedGenerator struct {
	gen   SegmentGenerator
	slots chan struct{}
}

// NewLimitedGenerator 建立最多同時執行 limit 個 Generate 的 LimitedGenerator(limit 至少 1)。
func NewLimitedGenerator(gen SegmentGenerator, limit int) *LimitedGenerator {
	return &LimitedGenerator{gen: gen, slots: make(chan struct{}, max(1, limit))}
}

// Generate 等到有名額才呼叫內層 Generate。等待期間 ctx 結束時回傳 ctx.Err()(wrapped)。
func (g *LimitedGenerator) Generate(ctx context.Context, inputPath, outPath string, start, duration float64) error {
	select {
	case g.slots <- struct{}{}:
	case <-ctx.Done():
		return fmt.Errorf("waiting for a segment generation slot: %w", ctx.Err())
	}
	defer func() { <-g.slots }()
	return g.gen.Generate(ctx, inputPath, outPath, start, duration)
}
