package handler

import (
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
