#!/bin/bash
# =============================================================================
# Integration test: transcode Play Mode → HLS 播放鏈（manifest → segment → 可解碼）
# 對 sample_mpeg4.avi 與 sample_wmv2.wmv 各跑一遍:
#   1. 已匯入且 play_mode == "transcode"
#   2. 取得 stream token，輪詢 manifest 直到 200（容忍首播 lazy 探測）+ VOD/ENDLIST
#   3. 首段 200，產物為 h264 + aac，且 ffmpeg 能完整解碼（無 error）
#   4. 跳抓末段（非零 start 的 on-demand 轉碼）200，同樣 h264 + aac、可解碼
#   5. 再抓一次末段：200、內容相同，且明顯比第一次快（命中 transcode 快取）
# 前置條件: test-runner 需有 ffmpeg/ffprobe（docker-compose.yml 的 test-runner 會 apk 安裝）
# fixture 由 scripts/gen_fixtures.sh 產生
# =============================================================================

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR}/test_helpers.sh"

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

bold "=== HLS transcode 播放鏈整合測試 ==="
check_prerequisites
for tool in ffmpeg ffprobe; do
    if ! command -v "$tool" &>/dev/null; then
        red "${tool} 未安裝"; exit 1
    fi
done

ADMIN_TOKEN=$(login_as "$ADMIN_USER" "$ADMIN_PASS")

# 自我佈建（冪等）：test_videos.sh 會刪掉最新匯入的影片，重新匯入補回來
echo ""
bold "[pre] 確保 transcode fixture 已匯入"
if ! import_fixture_source "$ADMIN_TOKEN"; then
    red "  找不到也建立不了 fixture 的 media source（IMPORT_DIR=${IMPORT_DIR:-/mnt/host/videos}）"
    exit 1
fi
green "  匯入完成（或全部跳過）"

# find_video_id <original_filename> — 逐頁找（q 是 title 全文檢索，不能拿來精確比對檔名）
find_video_id() {
    local filename="$1" page=1 resp id
    while :; do
        resp=$(curl -s "${API_BASE}/api/videos?page_size=100&page=${page}" \
            -H "Authorization: Bearer ${ADMIN_TOKEN}")
        id=$(echo "$resp" | jq -r --arg f "$filename" \
            '.data[]? | select(.original_filename == $f) | .id' | head -1)
        if [ -n "$id" ] || [ "$(echo "$resp" | jq '.data | length? // 0')" -lt 100 ]; then
            echo "$id"
            return 0
        fi
        page=$((page + 1))
    done
}

# probe_codec <file> <stream selector> — mpegts 會對同一 stream 印多行，取第一行
probe_codec() {
    ffprobe -v error -select_streams "$2" -show_entries stream=codec_name \
        -of csv=p=0 "$1" 2>/dev/null | head -1 | cut -d, -f1
}

# fetch_segment <url> <out file> — 印出 "<http_code> <time_total>"
fetch_segment() {
    curl -s -o "$2" -w "%{http_code} %{time_total}\n" "$1"
}

# assert_playable_segment <label> <file> — h264 + aac 且完整解碼無 error
assert_playable_segment() {
    local label="$1" file="$2" decode_errors
    assert_eq "${label} 視訊為 h264" "h264" "$(probe_codec "$file" v:0)"
    assert_eq "${label} 音訊為 aac" "aac" "$(probe_codec "$file" a:0)"
    decode_errors=$(ffmpeg -hide_banner -v error -i "$file" -f null - 2>&1 || echo "ffmpeg exited non-zero")
    assert_eq "${label} 可完整解碼（無 error）" "" "$decode_errors"
}

check_transcode_video() {
    local filename="$1" video_id play_mode stream_token code playlist
    local first_seg last_seg last_time second_time faster
    local base="${API_BASE}/api/videos"

    echo ""
    bold "[${filename}] play_mode 與 manifest"

    video_id=$(find_video_id "$filename")
    assert_not_empty "找到 ${filename} 的影片 ID" "$video_id"
    [ -n "$video_id" ] || return 0

    play_mode=$(curl -s "${base}/${video_id}" -H "Authorization: Bearer ${ADMIN_TOKEN}" \
        | jq -r '.data.play_mode // empty')
    assert_eq "${filename} play_mode 為 transcode" "transcode" "$play_mode"

    stream_token=$(curl -s "${base}/${video_id}/stream-token" -H "Authorization: Bearer ${ADMIN_TOKEN}" \
        | jq -r '.data.token // empty')
    assert_not_empty "stream token 不為空" "$stream_token"

    playlist="${WORK_DIR}/${filename}.m3u8"
    code=""
    for _ in $(seq 1 60); do
        code=$(curl -s -o "$playlist" -w "%{http_code}" \
            "${base}/${video_id}/hls/index.m3u8?token=${stream_token}")
        [ "$code" = "200" ] && break
        sleep 0.5
    done
    assert_eq "manifest 回 200（容忍首播 lazy 探測）" "200" "$code"
    [ "$code" = "200" ] || return 0
    assert_contains "manifest 為 VOD 類型" "$(cat "$playlist")" "#EXT-X-PLAYLIST-TYPE:VOD"
    assert_contains "manifest 包含 ENDLIST" "$(cat "$playlist")" "#EXT-X-ENDLIST"
    # 30s 影片 / 6s 分段：至少要有多段，跳抓末段才會走非零 start
    assert_gte "manifest 至少 4 段" 4 "$(grep -cE '^seg[0-9]{5}\.ts' "$playlist")"

    first_seg=$(grep -E '^seg[0-9]{5}\.ts\?token=' "$playlist" | head -1 || true)
    last_seg=$(grep -E '^seg[0-9]{5}\.ts\?token=' "$playlist" | tail -1 || true)
    assert_not_empty "manifest 的 segment 行帶 token" "$first_seg"
    [ -n "$first_seg" ] || return 0

    bold "[${filename}] 首段"
    read -r code _ < <(fetch_segment "${base}/${video_id}/hls/${first_seg}" "${WORK_DIR}/first.ts")
    assert_eq "首段回 200" "200" "$code"
    assert_playable_segment "首段" "${WORK_DIR}/first.ts"

    bold "[${filename}] 跳抓末段（on-demand 轉碼）"
    read -r code last_time < <(fetch_segment "${base}/${video_id}/hls/${last_seg}" "${WORK_DIR}/last.ts")
    assert_eq "末段回 200" "200" "$code"
    assert_playable_segment "末段" "${WORK_DIR}/last.ts"

    bold "[${filename}] 末段第二次請求命中快取"
    read -r code second_time < <(fetch_segment "${base}/${video_id}/hls/${last_seg}" "${WORK_DIR}/again.ts")
    assert_eq "第二次請求回 200" "200" "$code"
    assert_eq "第二次內容與第一次相同" "$(md5sum < "${WORK_DIR}/last.ts")" "$(md5sum < "${WORK_DIR}/again.ts")"
    # 轉碼要起 ffmpeg + ffprobe 驗證（實測 >0.1s），快取命中只讀檔（約 2ms）；
    # 不到一半時間才算命中。快取只在 API 啟動時清空：對同一個 stack 重跑本 suite 時
    # 「第一次」就已命中，時間比較沒有意義，改為略過（task test-integration 每次都是全新 stack）
    if awk -v b="$last_time" 'BEGIN { exit !(b < 0.02) }'; then
        yellow "  末段第一次就已命中快取（${last_time}s，stack 非全新），略過時間比較"
        return 0
    fi
    faster=$(awk -v a="$second_time" -v b="$last_time" 'BEGIN { print (a * 2 < b) ? "yes" : "no" }')
    assert_eq "第二次（${second_time}s）不到第一次（${last_time}s）的一半" "yes" "$faster"
}

check_transcode_video "sample_mpeg4.avi"
check_transcode_video "sample_wmv2.wmv"

# ---------------------------------------------------------------------------
print_summary "HLS transcode 播放鏈"
exit $?
