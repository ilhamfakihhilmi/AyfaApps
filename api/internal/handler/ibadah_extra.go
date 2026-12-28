package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/middleware"
	"ayfa-api/internal/service"
)

func (h *APIHandler) ListDailyDoas(c *gin.Context) {
	res, err := h.ibadah.GetDailyDoas(c.Request.Context())
	if err != nil {
		Fail(c, http.StatusBadGateway, "DOA_UNAVAILABLE", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) GetMyIbadahTracker(c *gin.Context) {
	u := middleware.CurrentUser(c)
	state, err := h.ibadah.GetIbadahTrackerState(c.Request.Context(), u.UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, state)
}

func (h *APIHandler) UpdateMyIbadahTracker(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req service.UpdateIbadahTrackerInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pengaturan tracker ibadah tidak valid")
		return
	}
	state, err := h.ibadah.UpdateIbadahTrackerSettings(c.Request.Context(), u.UID, req)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, state)
}

func (h *APIHandler) UpsertMyIbadahChecklist(c *gin.Context) {
	u := middleware.CurrentUser(c)
	date := c.Param("date")
	var req service.UpsertChecklistInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data checklist harian tidak valid")
		return
	}
	state, err := h.ibadah.UpsertIbadahDailyChecklist(c.Request.Context(), u.UID, date, req)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, state)
}
