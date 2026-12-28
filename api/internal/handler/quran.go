package handler

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/middleware"
	"ayfa-api/internal/service"
)

func (h *APIHandler) ListQuranSurahs(c *gin.Context) {
	res, err := h.ibadah.GetQuranSurahs(c.Request.Context())
	if err != nil {
		Fail(c, http.StatusBadGateway, "QURAN_UNAVAILABLE", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) GetQuranSurah(c *gin.Context) {
	num, err := strconv.Atoi(c.Param("number"))
	if err != nil || num < 1 || num > 114 {
		Fail(c, http.StatusBadRequest, "INVALID_SURAH", "Nomor surah harus antara 1 dan 114")
		return
	}
	res, err := h.ibadah.GetQuranSurahDetail(c.Request.Context(), num)
	if err != nil {
		Fail(c, http.StatusBadGateway, "QURAN_UNAVAILABLE", err.Error())
		return
	}
	OK(c, res)
}

func (h *APIHandler) GetMyQuranState(c *gin.Context) {
	u := middleware.CurrentUser(c)
	state, err := h.ibadah.GetQuranState(c.Request.Context(), u.UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, state)
}

func (h *APIHandler) UpdateMyQuranState(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req service.UpdateQuranStateInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data preferensi Al-Qur'an tidak valid")
		return
	}
	state, err := h.ibadah.UpdateQuranState(c.Request.Context(), u.UID, req)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, state)
}

func (h *APIHandler) GetFamilyKhatam(c *gin.Context) {
	famID := c.Param("familyId")
	khatam, err := h.ibadah.GetKhatamTarget(c.Request.Context(), famID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, khatam)
}

func (h *APIHandler) SaveFamilyKhatam(c *gin.Context) {
	u := middleware.CurrentUser(c)
	famID := c.Param("familyId")
	var req service.SaveKhatamInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data target khatam tidak valid")
		return
	}
	khatam, err := h.ibadah.SaveKhatamTarget(c.Request.Context(), famID, req, *u)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, khatam)
}

func (h *APIHandler) ToggleFamilyKhatamJuz(c *gin.Context) {
	u := middleware.CurrentUser(c)
	famID := c.Param("familyId")
	juz, err := strconv.Atoi(c.Param("juz"))
	if err != nil || juz < 1 || juz > 30 {
		Fail(c, http.StatusBadRequest, "INVALID_JUZ", "Nomor juz harus antara 1 dan 30")
		return
	}
	var body struct {
		Completed bool `json:"completed"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Payload status juz tidak valid")
		return
	}
	khatam, err := h.ibadah.ToggleKhatamJuz(c.Request.Context(), famID, juz, body.Completed, *u)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, khatam)
}
