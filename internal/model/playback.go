package model

// PlaybackSource is where a Video's bytes are read from, and how they play.
type PlaybackSource struct {
	// Path is the validated on-disk file of a Video on a Media Source.
	Path     string
	PlayMode PlayMode
	MimeType string
}
