ALTER TABLE videos ADD COLUMN minio_object_key VARCHAR(1000) NOT NULL DEFAULT '';

COMMENT ON COLUMN videos.minio_object_key IS '舊欄位，重構完成後不再使用，僅用於遷移期間';
