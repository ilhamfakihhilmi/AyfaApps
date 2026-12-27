package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/middleware"
	"ayfa-api/internal/service"
)

func (h *APIHandler) ParseWARecap(c *gin.Context) {
	var req struct {
		Text string `json:"text"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Format permintaan tidak valid")
		return
	}
	res, err := h.tools.ParseWARecap(c.Request.Context(), c.Param("familyId"), req.Text)
	if err != nil {
		Fail(c, http.StatusBadRequest, "PARSE_FAILED", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) ConfirmWARecap(c *gin.Context) {
	var req service.WARecapConfirmInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data konfirmasi rekap tidak valid")
		return
	}
	res, err := h.tools.ConfirmWARecap(c.Request.Context(), c.Param("familyId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CONFIRM_FAILED", err.Error())
		return
	}
	Created(c, res)
}

func (h *APIHandler) ListCategoryRules(c *gin.Context) {
	rules, err := h.tools.ListCategoryRules(c.Request.Context(), c.Param("familyId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, rules)
}

func (h *APIHandler) UpsertCategoryRule(c *gin.Context) {
	var req struct {
		Keyword  string `json:"keyword"`
		Category string `json:"category"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data aturan kategori tidak valid")
		return
	}
	rules, err := h.tools.UpsertCategoryRule(c.Request.Context(), c.Param("familyId"), req.Keyword, req.Category)
	if err != nil {
		Fail(c, http.StatusBadRequest, "RULE_FAILED", err.Error())
		return
	}
	OK(c, rules)
}

func (h *APIHandler) DeleteCategoryRule(c *gin.Context) {
	rules, err := h.tools.DeleteCategoryRule(c.Request.Context(), c.Param("familyId"), c.Param("keyword"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, rules)
}
