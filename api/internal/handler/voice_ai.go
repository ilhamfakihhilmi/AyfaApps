package handler

import (
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/service"
)

func (h *APIHandler) ParseVoice(c *gin.Context) {
	var req service.VoiceParseInput
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Transcript) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Transkrip suara tidak boleh kosong")
		return
	}
	if strings.TrimSpace(req.Context) == "" {
		req.Context = "auto"
	}
	res, err := h.tools.ParseVoice(c.Request.Context(), c.Param("familyId"), req)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) TranscribeVoiceAudio(c *gin.Context) {
	fh, err := c.FormFile("audio")
	if err != nil || fh == nil {
		Fail(c, http.StatusBadRequest, "INVALID_AUDIO", "File audio tidak ditemukan.")
		return
	}
	if fh.Size > service.MaxVoiceAudioBytes {
		Fail(c, http.StatusBadRequest, "AUDIO_TOO_LARGE", "Ukuran rekaman suara maksimal 8 MB.")
		return
	}
	f, err := fh.Open()
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_AUDIO", "Gagal membaca file audio.")
		return
	}
	defer f.Close()

	data, err := io.ReadAll(io.LimitReader(f, service.MaxVoiceAudioBytes+1))
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_AUDIO", "Gagal membaca isi file audio.")
		return
	}
	if len(data) == 0 {
		Fail(c, http.StatusBadRequest, "INVALID_AUDIO", "Rekaman suara kosong.")
		return
	}
	if len(data) > service.MaxVoiceAudioBytes {
		Fail(c, http.StatusBadRequest, "AUDIO_TOO_LARGE", "Ukuran rekaman suara maksimal 8 MB.")
		return
	}

	mime := strings.TrimSpace(c.PostForm("mimeType"))
	if mime == "" {
		mime = strings.TrimSpace(fh.Header.Get("Content-Type"))
	}
	res, err := h.tools.TranscribeVoiceAudio(c.Request.Context(), service.VoiceTranscribeInput{
		AudioBytes: data,
		MimeType:   mime,
		Lang:       strings.TrimSpace(c.PostForm("lang")),
	})
	if err != nil {
		status := http.StatusInternalServerError
		msg := err.Error()
		switch {
		case strings.Contains(msg, "belum aktif"):
			status = http.StatusServiceUnavailable
		case strings.Contains(msg, "Format audio") || strings.Contains(msg, "kosong") || strings.Contains(msg, "maksimal") || strings.Contains(msg, "tidak terdengar"):
			status = http.StatusBadRequest
		}
		Fail(c, status, "TRANSCRIBE_FAILED", msg)
		return
	}
	OK(c, res)
}
