package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const MaxVoiceAudioBytes = 8 << 20 // 8 MB

type VoiceTranscribeInput struct {
	AudioBytes []byte
	MimeType   string
	Lang       string
}

type VoiceTranscribeResult struct {
	Transcript string `json:"transcript"`
	Model      string `json:"model"`
}

type AudioTranscribeLLMFunc func(ctx context.Context, in VoiceTranscribeInput) (*VoiceTranscribeResult, error)

var allowedAudioMIMEs = map[string]bool{
	"audio/webm": true,
	"audio/mp4":  true,
	"audio/ogg":  true,
	"audio/wav":  true,
	"audio/mpeg": true,
	"audio/aac":  true,
	"audio/flac": true,
}

func normalizeAudioMimeType(raw string) (string, error) {
	base := strings.ToLower(strings.TrimSpace(raw))
	if idx := strings.Index(base, ";"); idx >= 0 {
		base = strings.TrimSpace(base[:idx])
	}
	if base == "" || base == "application/octet-stream" {
		return "audio/webm", nil
	}
	switch base {
	case "audio/m4a", "audio/x-m4a", "audio/mp4a-latm", "video/mp4":
		return "audio/mp4", nil
	case "audio/x-wav":
		return "audio/wav", nil
	case "audio/mp3":
		return "audio/mpeg", nil
	case "video/webm":
		return "audio/webm", nil
	}
	if allowedAudioMIMEs[base] {
		return base, nil
	}
	return "", fmt.Errorf("Format audio tidak didukung (%s).", base)
}

func (s *ToolsService) TranscribeVoiceAudio(ctx context.Context, in VoiceTranscribeInput) (*VoiceTranscribeResult, error) {
	if len(in.AudioBytes) == 0 {
		return nil, fmt.Errorf("Rekaman suara kosong.")
	}
	if len(in.AudioBytes) > MaxVoiceAudioBytes {
		return nil, fmt.Errorf("Ukuran rekaman suara maksimal 8 MB.")
	}
	mime, err := normalizeAudioMimeType(in.MimeType)
	if err != nil {
		return nil, err
	}
	in.MimeType = mime
	if strings.TrimSpace(in.Lang) == "" {
		in.Lang = "id-ID"
	}

	if s.audioTranscribeLLM != nil {
		res, err := s.audioTranscribeLLM(ctx, in)
		if err != nil {
			return nil, err
		}
		if res == nil || strings.TrimSpace(res.Transcript) == "" {
			return nil, fmt.Errorf("Suara tidak terdengar jelas. Coba rekam ulang lebih dekat ke mikrofon.")
		}
		res.Transcript = strings.TrimSpace(res.Transcript)
		return res, nil
	}

	if s.geminiAPIKey == "" {
		return nil, fmt.Errorf("Layanan transkrip audio Gemini belum aktif di server.")
	}

	prompt := fmt.Sprintf(
		"Transkripsikan rekaman suara ini secara akurat apa adanya dalam Bahasa Indonesia (%s). "+
			"Tulis angka dan nominal uang dengan wajar (contoh: 45rb, 150 ribu, 1,5 juta, atau 45000). "+
			"Jangan tambahkan komentar, penjelasan, atau tanda kutip. "+
			"Jika tidak ada suara ucapan yang jelas atau hanya hening, kembalikan string kosong.",
		in.Lang,
	)

	schema := map[string]any{
		"type": "OBJECT",
		"properties": map[string]any{
			"transcript": map[string]any{"type": "STRING"},
		},
		"required": []string{"transcript"},
	}

	reqBody := map[string]any{
		"contents": []map[string]any{
			{
				"parts": []map[string]any{
					{"text": prompt},
					{
						"inline_data": map[string]any{
							"mime_type": mime,
							"data":      base64.StdEncoding.EncodeToString(in.AudioBytes),
						},
					},
				},
			},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"responseSchema":   schema,
			"temperature":      0.0,
		},
	}

	rawReq, err := json.Marshal(reqBody)
	if err != nil {
		return nil, err
	}

	modelsToTry := s.geminiModelsToTry()
	hasPro := false
	for _, m := range modelsToTry {
		if m == "gemini-2.5-pro" {
			hasPro = true
			break
		}
	}
	if !hasPro {
		modelsToTry = append(modelsToTry, "gemini-2.5-pro")
	}

	var (
		body      []byte
		usedModel string
		lastErr   error
	)
	for _, model := range modelsToTry {
		gCtx, cancel := context.WithTimeout(ctx, 35*time.Second)
		endpoint := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent", model)
		httpReq, err := http.NewRequestWithContext(gCtx, http.MethodPost, endpoint, bytes.NewReader(rawReq))
		if err != nil {
			cancel()
			return nil, err
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("x-goog-api-key", s.geminiAPIKey)

		resp, err := http.DefaultClient.Do(httpReq)
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		respBody, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
		_ = resp.Body.Close()
		cancel()
		if err != nil {
			lastErr = err
			continue
		}
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("gemini %s status %d", model, resp.StatusCode)
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return nil, fmt.Errorf("gemini %s status %d", model, resp.StatusCode)
		}
		body = respBody
		usedModel = model
		break
	}

	if len(body) == 0 {
		if lastErr != nil {
			return nil, lastErr
		}
		return nil, fmt.Errorf("gemini audio tidak mengembalikan respons")
	}

	var gResp struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(body, &gResp); err != nil {
		return nil, err
	}
	if len(gResp.Candidates) == 0 || len(gResp.Candidates[0].Content.Parts) == 0 {
		return nil, fmt.Errorf("Suara tidak terdengar jelas. Coba rekam ulang lebih dekat ke mikrofon.")
	}
	jsonText := strings.TrimSpace(gResp.Candidates[0].Content.Parts[0].Text)
	jsonText = strings.TrimPrefix(jsonText, "```json")
	jsonText = strings.TrimPrefix(jsonText, "```")
	jsonText = strings.TrimSuffix(jsonText, "```")
	jsonText = strings.TrimSpace(jsonText)

	var parsed struct {
		Transcript string `json:"transcript"`
	}
	if err := json.Unmarshal([]byte(jsonText), &parsed); err != nil {
		return nil, err
	}
	transcript := strings.TrimSpace(parsed.Transcript)
	if transcript == "" {
		return nil, fmt.Errorf("Suara tidak terdengar jelas. Coba rekam ulang lebih dekat ke mikrofon.")
	}
	return &VoiceTranscribeResult{
		Transcript: transcript,
		Model:      usedModel,
	}, nil
}
