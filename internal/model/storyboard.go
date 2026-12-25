package model

import "time"

// StoryboardLayout is how a Storyboard is cut: how far apart its frames are,
// how tall each one is (its width follows the Video's aspect ratio) and how
// many of them one sprite holds.
type StoryboardLayout struct {
	IntervalSeconds int
	FrameHeight     int
	Columns         int
	Rows            int
}

// Storyboard is a Video's Storyboard (GLOSSARY.md): frames taken every
// IntervalSeconds, packed left to right, top to bottom into sprite images of
// Columns x Rows frames. Frame n shows the Video somewhere in
// [n*IntervalSeconds, (n+1)*IntervalSeconds).
type Storyboard struct {
	VideoID         string    `json:"-"`
	IntervalSeconds int       `json:"interval_seconds"`
	FrameWidth      int       `json:"frame_width"`
	FrameHeight     int       `json:"frame_height"`
	Columns         int       `json:"columns"`
	Rows            int       `json:"rows"`
	FrameCount      int       `json:"frame_count"`
	CreatedAt       time.Time `json:"-"`
}

// StoryboardView is a Storyboard as the player gets it: the layout plus a URL
// for each sprite, in order.
type StoryboardView struct {
	Storyboard
	SpriteURLs []string `json:"sprite_urls"`
}

// SpriteCount is how many sprite images the Storyboard's frames fill.
func (s *Storyboard) SpriteCount() int {
	perSprite := s.Columns * s.Rows
	if perSprite <= 0 {
		return 0
	}
	return (s.FrameCount + perSprite - 1) / perSprite
}
