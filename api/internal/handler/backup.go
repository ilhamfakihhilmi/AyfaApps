package handler

import (
	"crypto/subtle"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/middleware"
)

const maxBackupUploadBytes = 25 << 20 // 25 MB

func (h *APIHandler) InternalRunScheduledBackup(c *gin.Context) {
	secret := h.cloudTasksSecret
	provided := strings.TrimSpace(c.GetHeader("X-Ayfa-Task-Secret"))
	if provided == "" {
		authHdr := c.GetHeader("Authorization")
		if strings.HasPrefix(strings.ToLower(authHdr), "bearer ") {
			provided = strings.TrimSpace(authHdr[7:])
		}
	}
	if secret == "" || provided == "" || subtle.ConstantTimeCompare([]byte(secret), []byte(provided)) != 1 {
		Fail(c, http.StatusUnauthorized, "UNAUTHORIZED", "Task secret tidak valid")
		return
	}
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	rec, skipped, err := h.backup.RunDriveBackup(c.Request.Context(), "schedule", "vercel-schedule")
	if err != nil {
		Fail(c, http.StatusInternalServerError, "BACKUP_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"skipped": skipped, "run": rec})
}

func (h *APIHandler) GDriveOAuthCallback(c *gin.Context) {
	frontendBase := "https://ayfa-apps.vercel.app"
	if h.backup != nil && h.backup.FrontendURL() != "" {
		frontendBase = strings.TrimRight(h.backup.FrontendURL(), "/")
	}
	redirectTarget := frontendBase + "/praktis?tab=pengaturan"

	if errParam := strings.TrimSpace(c.Query("error")); errParam != "" {
		c.Redirect(http.StatusFound, redirectTarget+"&gdrive=error&msg="+url.QueryEscape("Otorisasi Google Drive dibatalkan: "+errParam))
		return
	}
	if h.backup == nil {
		c.Redirect(http.StatusFound, redirectTarget+"&gdrive=error&msg="+url.QueryEscape("Layanan backup belum tersedia"))
		return
	}
	code := strings.TrimSpace(c.Query("code"))
	state := strings.TrimSpace(c.Query("state"))
	if _, err := h.backup.HandleOAuthCallback(c.Request.Context(), code, state); err != nil {
		c.Redirect(http.StatusFound, redirectTarget+"&gdrive=error&msg="+url.QueryEscape(err.Error()))
		return
	}
	c.Redirect(http.StatusFound, redirectTarget+"&gdrive=connected")
}

func (h *APIHandler) GetBackupStatus(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	status, err := h.backup.GetStatus(c.Request.Context())
	if err != nil {
		Fail(c, http.StatusInternalServerError, "BACKUP_STATUS_FAILED", err.Error())
		return
	}
	OK(c, status)
}

func (h *APIHandler) GetGDriveAuthURL(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	u := middleware.CurrentUser(c)
	authURL, err := h.backup.GetAuthURL(c.Param("familyId"), u.UID)
	if err != nil {
		Fail(c, http.StatusBadRequest, "GDRIVE_NOT_CONFIGURED", err.Error())
		return
	}
	OK(c, gin.H{"authUrl": authURL})
}

func (h *APIHandler) UpdateBackupConfig(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	var req struct {
		AutoEnabled   bool   `json:"autoEnabled"`
		RetentionDays int    `json:"retentionDays"`
		FolderName    string `json:"folderName"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Payload konfigurasi tidak valid")
		return
	}
	if err := h.backup.UpdateBackupConfig(c.Request.Context(), req.AutoEnabled, req.RetentionDays, req.FolderName); err != nil {
		Fail(c, http.StatusInternalServerError, "CONFIG_SAVE_FAILED", err.Error())
		return
	}
	status, err := h.backup.GetStatus(c.Request.Context())
	if err != nil {
		Fail(c, http.StatusInternalServerError, "BACKUP_STATUS_FAILED", err.Error())
		return
	}
	OK(c, status)
}

func (h *APIHandler) DisconnectGDrive(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	if err := h.backup.DisconnectDrive(c.Request.Context()); err != nil {
		Fail(c, http.StatusInternalServerError, "DISCONNECT_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"disconnected": true})
}

func (h *APIHandler) RunManualBackup(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	u := middleware.CurrentUser(c)
	actor := u.DisplayName
	if actor == "" {
		actor = u.UID
	}
	rec, _, err := h.backup.RunDriveBackup(c.Request.Context(), "manual", actor)
	if err != nil {
		Fail(c, http.StatusBadRequest, "BACKUP_FAILED", err.Error())
		return
	}
	OK(c, rec)
}

func (h *APIHandler) DownloadDatabaseBackup(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	u := middleware.CurrentUser(c)
	actor := u.DisplayName
	if actor == "" {
		actor = u.UID
	}
	fileName, data, err := h.backup.DownloadBackup(c.Request.Context(), actor)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "BACKUP_DOWNLOAD_FAILED", err.Error())
		return
	}
	c.Header("Content-Disposition", `attachment; filename="`+fileName+`"`)
	c.Header("Cache-Control", "no-store")
	c.Data(http.StatusOK, "application/octet-stream", data)
}

func readBackupUpload(c *gin.Context) ([]byte, error) {
	fh, err := c.FormFile("file")
	if err != nil {
		return nil, err
	}
	if fh.Size > maxBackupUploadBytes {
		return nil, http.ErrContentLength
	}
	f, err := fh.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(io.LimitReader(f, maxBackupUploadBytes+1))
}

func (h *APIHandler) InspectBackupFile(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	ct := strings.ToLower(c.GetHeader("Content-Type"))
	if strings.HasPrefix(ct, "multipart/form-data") {
		raw, err := readBackupUpload(c)
		if err != nil {
			Fail(c, http.StatusBadRequest, "INVALID_FILE", "File backup tidak dapat dibaca (maks. 25 MB)")
			return
		}
		if len(raw) > maxBackupUploadBytes {
			Fail(c, http.StatusBadRequest, "FILE_TOO_LARGE", "Ukuran file backup melebihi batas 25 MB")
			return
		}
		info, err := h.backup.InspectEnvelope(raw)
		if err != nil {
			Fail(c, http.StatusBadRequest, "INVALID_BACKUP", err.Error())
			return
		}
		OK(c, info)
		return
	}

	var req struct {
		FileID string `json:"fileId"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.FileID) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "fileId atau file upload wajib diisi")
		return
	}
	info, err := h.backup.InspectFromDrive(c.Request.Context(), req.FileID)
	if err != nil {
		Fail(c, http.StatusBadRequest, "INSPECT_FAILED", err.Error())
		return
	}
	OK(c, info)
}

func (h *APIHandler) RestoreBackupFromDrive(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	var req struct {
		FileID      string `json:"fileId"`
		Mode        string `json:"mode"`
		ConfirmText string `json:"confirmText"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.FileID) == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "fileId wajib diisi")
		return
	}
	if strings.ToUpper(strings.TrimSpace(req.ConfirmText)) != "PULIHKAN" {
		Fail(c, http.StatusBadRequest, "CONFIRM_REQUIRED", "Ketik \"PULIHKAN\" untuk mengonfirmasi pemulihan database")
		return
	}
	summary, err := h.backup.RestoreFromDrive(c.Request.Context(), req.FileID, req.Mode)
	if err != nil {
		Fail(c, http.StatusBadRequest, "RESTORE_FAILED", err.Error())
		return
	}
	OK(c, summary)
}

func (h *APIHandler) RestoreBackupFromUpload(c *gin.Context) {
	if h.backup == nil {
		Fail(c, http.StatusServiceUnavailable, "BACKUP_UNAVAILABLE", "Layanan backup belum aktif")
		return
	}
	confirmText := strings.ToUpper(strings.TrimSpace(c.PostForm("confirmText")))
	if confirmText != "PULIHKAN" {
		Fail(c, http.StatusBadRequest, "CONFIRM_REQUIRED", "Ketik \"PULIHKAN\" untuk mengonfirmasi pemulihan database")
		return
	}
	mode := strings.TrimSpace(c.PostForm("mode"))
	raw, err := readBackupUpload(c)
	if err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_FILE", "File backup tidak dapat dibaca (maks. 25 MB)")
		return
	}
	if len(raw) > maxBackupUploadBytes {
		Fail(c, http.StatusBadRequest, "FILE_TOO_LARGE", "Ukuran file backup melebihi batas 25 MB")
		return
	}
	summary, err := h.backup.RestoreFromBytes(c.Request.Context(), raw, mode)
	if err != nil {
		Fail(c, http.StatusBadRequest, "RESTORE_FAILED", err.Error())
		return
	}
	OK(c, summary)
}
