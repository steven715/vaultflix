CREATE TABLE video_storyboards (
    video_id         UUID PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
    interval_seconds INT NOT NULL,
    frame_width      INT NOT NULL,
    frame_height     INT NOT NULL,
    sprite_columns   INT NOT NULL,
    sprite_rows      INT NOT NULL,
    frame_count      INT NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
