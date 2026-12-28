package handler

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/middleware"
	"ayfa-api/internal/service"
)

func (h *APIHandler) ListIbadahCities(c *gin.Context) {
	q := c.Query("q")
	OK(c, h.ibadah.SearchCities(c.Request.Context(), q))
}

func (h *APIHandler) GetIbadahSchedule(c *gin.Context) {
	cityID := c.Query("cityId")
	cityName := c.Query("cityName")
	tz := c.Query("tz")
	var lat, lon float64
	if raw := c.Query("lat"); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil {
			lat = v
		}
	}
	if raw := c.Query("lon"); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil {
			lon = v
		}
	}
	res, err := h.ibadah.GetSchedule30Days(c.Request.Context(), cityID, cityName, lat, lon, tz)
	if err != nil {
		Fail(c, http.StatusBadGateway, "SCHEDULE_UNAVAILABLE", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) GetMyIbadahPrefs(c *gin.Context) {
	u := middleware.CurrentUser(c)
	prefs, err := h.ibadah.GetPrayerPreferences(c.Request.Context(), u.UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, prefs)
}

func (h *APIHandler) UpdateMyIbadahPrefs(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req service.UpdatePrayerPrefsInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pengaturan sholat tidak valid")
		return
	}
	prefs, err := h.ibadah.UpdatePrayerPreferences(c.Request.Context(), u.UID, req)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, prefs)
}

func (h *APIHandler) EvaluateMyIbadahAlerts(c *gin.Context) {
	u := middleware.CurrentUser(c)
	sent, err := h.ibadah.EvaluateUserPrayerNotifications(c.Request.Context(), u.UID, time.Now())
	if err != nil {
		Fail(c, http.StatusInternalServerError, "EVAL_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"created": sent})
}
