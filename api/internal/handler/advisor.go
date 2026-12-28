package handler

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

func (h *APIHandler) GetFinancialAdvice(c *gin.Context) {
	famID := c.Param("familyId")
	month := c.Query("month")
	if month == "" {
		month = time.Now().Format("2006-01")
	}
	res, err := h.tools.ComputeFinancialAdvice(c.Request.Context(), famID, month)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "ADVICE_FAILED", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) GenerateFinancialAdvice(c *gin.Context) {
	famID := c.Param("familyId")
	var req struct {
		Month string `json:"month"`
		Force bool   `json:"force"`
	}
	_ = c.ShouldBindJSON(&req)
	if req.Month == "" {
		req.Month = time.Now().Format("2006-01")
	}
	res, err := h.tools.GenerateAIFinancialAdvice(c.Request.Context(), famID, req.Month, req.Force)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "AI_ADVICE_FAILED", err.Error())
		return
	}
	OK(c, res)
}
