package handler

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/middleware"
	"ayfa-api/internal/service"
)

func (h *APIHandler) GetCaptureToken(c *gin.Context) {
	u := middleware.CurrentUser(c)
	tok, err := h.notif.GetOrRotateCaptureToken(c.Request.Context(), u.UID, false)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	scheme := "https"
	if strings.HasPrefix(c.Request.Host, "localhost") || strings.HasPrefix(c.Request.Host, "127.0.0.1") {
		scheme = "http"
	}
	OK(c, gin.H{
		"token":      tok,
		"uid":        u.UID,
		"familyId":   u.FamilyID,
		"webhookUrl": scheme + "://" + c.Request.Host + "/api/v1/ingest/transaction",
	})
}

func (h *APIHandler) RotateCaptureToken(c *gin.Context) {
	u := middleware.CurrentUser(c)
	tok, err := h.notif.GetOrRotateCaptureToken(c.Request.Context(), u.UID, true)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, gin.H{"token": tok})
}

func (h *APIHandler) IngestCapturedTransaction(c *gin.Context) {
	var req service.TxCaptureInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format payload notifikasi tidak valid")
		return
	}
	provided := strings.TrimSpace(c.GetHeader("X-Ayfa-Capture-Token"))
	if provided == "" {
		provided = strings.TrimSpace(req.Token)
	}
	if !h.notif.VerifyCaptureToken(c.Request.Context(), req.UID, provided) {
		Fail(c, http.StatusUnauthorized, "UNAUTHORIZED", "Capture token tidak valid")
		return
	}
	res, err := h.tools.IngestCapturedNotification(c.Request.Context(), h.notif, req)
	if err != nil {
		Fail(c, http.StatusBadRequest, "INGEST_FAILED", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) SimulateTxCapture(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		SourceApp string `json:"sourceApp"`
		Title     string `json:"title"`
		Text      string `json:"text"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format simulasi tidak valid")
		return
	}
	res, err := h.tools.IngestCapturedNotification(c.Request.Context(), h.notif, service.TxCaptureInput{
		UID:       u.UID,
		FamilyID:  c.Param("familyId"),
		SourceApp: req.SourceApp,
		Title:     req.Title,
		Text:      req.Text,
	})
	if err != nil {
		Fail(c, http.StatusBadRequest, "SIMULATE_FAILED", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) ConfirmCapturedTx(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req service.TxConfirmInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data konfirmasi transaksi tidak valid")
		return
	}
	res, err := h.tools.ConfirmCapturedNotification(c.Request.Context(), u.UID, c.Param("notifId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CONFIRM_FAILED", err.Error())
		return
	}
	Created(c, res)
}
