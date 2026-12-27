package middleware

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"firebase.google.com/go/v4/auth"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

const quotaExceededMsg = "Kuota harian database Firebase sementara habis (reset otomatis pukul 15.00 WIB). Data Anda tetap aman, silakan coba lagi nanti."

func isQuotaError(err error) bool {
	if err == nil {
		return false
	}
	if status.Code(err) == codes.ResourceExhausted {
		return true
	}
	return strings.Contains(strings.ToLower(err.Error()), "quota exceeded")
}

const CtxUserKey = "ayfa_user"

func Auth(appMode string, fbAuth *auth.Client, store repository.Store) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw := ""
		authHeader := c.GetHeader("Authorization")
		if strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
			raw = strings.TrimSpace(authHeader[7:])
		} else if q := strings.TrimSpace(c.Query("token")); q != "" {
			// Supports EventSource SSE which cannot set Authorization headers.
			raw = q
		}
		if raw == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"data":  nil,
				"error": gin.H{"code": "UNAUTHORIZED", "message": "Silakan masuk terlebih dahulu"},
			})
			return
		}

		// Local Dev mode token format: dev:<uid>
		if appMode == "dev" && strings.HasPrefix(raw, "dev:") {
			uid := strings.TrimPrefix(raw, "dev:")
			user, err := store.GetUser(c.Request.Context(), uid)
			if err != nil {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
					"data":  nil,
					"error": gin.H{"code": "UNAUTHORIZED", "message": "Akun lokal tidak ditemukan"},
				})
				return
			}
			c.Set(CtxUserKey, user)
			c.Next()
			return
		}

		// Firebase ID Token verification
		if fbAuth == nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"data":  nil,
				"error": gin.H{"code": "UNAUTHORIZED", "message": "Token tidak valid"},
			})
			return
		}
		verified, err := fbAuth.VerifyIDToken(c.Request.Context(), raw)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"data":  nil,
				"error": gin.H{"code": "UNAUTHORIZED", "message": "Sesi habis atau token tidak valid"},
			})
			return
		}
		user, err := store.GetUser(c.Request.Context(), verified.UID)
		if err != nil {
			if !errors.Is(err, repository.ErrNotFound) {
				if isQuotaError(err) {
					c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{
						"data":  nil,
						"error": gin.H{"code": "QUOTA_EXCEEDED", "message": quotaExceededMsg},
					})
					return
				}
				c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{
					"data":  nil,
					"error": gin.H{"code": "DB_UNAVAILABLE", "message": "Gagal memuat profil akun sementara. Silakan coba lagi beberapa saat."},
				})
				return
			}
			email, _ := verified.Claims["email"].(string)
			name, _ := verified.Claims["name"].(string)
			if name == "" {
				name = strings.Split(email, "@")[0]
			}
			user = &domain.User{
				UID:         verified.UID,
				Email:       email,
				DisplayName: name,
				Role:        "Suami",
				Preferences: domain.UserPreferences{Theme: "light", SimpleMode: false},
				CreatedAt:   time.Now(),
			}
			_ = store.SaveUser(c.Request.Context(), user)
		}
		c.Set(CtxUserKey, user)
		c.Next()
	}
}

func CurrentUser(c *gin.Context) *domain.User {
	if v, ok := c.Get(CtxUserKey); ok {
		if u, ok := v.(*domain.User); ok {
			return u
		}
	}
	return nil
}

func CurrentActor(c *gin.Context) *domain.Member {
	u := CurrentUser(c)
	if u == nil {
		return &domain.Member{UID: "", DisplayName: "Sistem"}
	}
	return &domain.Member{
		UID:         u.UID,
		DisplayName: u.DisplayName,
		Email:       u.Email,
		Role:        u.Role,
	}
}

func FamilyMember(store repository.Store) gin.HandlerFunc {
	return func(c *gin.Context) {
		familyID := c.Param("familyId")
		user := CurrentUser(c)
		if familyID == "" || user == nil {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"data":  nil,
				"error": gin.H{"code": "FORBIDDEN", "message": "Akses ruang keluarga ditolak"},
			})
			return
		}
		ok, err := store.IsFamilyMember(c.Request.Context(), familyID, user.UID)
		if err != nil {
			if isQuotaError(err) {
				c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{
					"data":  nil,
					"error": gin.H{"code": "QUOTA_EXCEEDED", "message": quotaExceededMsg},
				})
				return
			}
			c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{
				"data":  nil,
				"error": gin.H{"code": "DB_UNAVAILABLE", "message": "Gagal memverifikasi akses ruang keluarga sementara. Silakan coba lagi."},
			})
			return
		}
		if !ok {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"data":  nil,
				"error": gin.H{"code": "FORBIDDEN", "message": "Anda bukan anggota ruang keluarga ini"},
			})
			return
		}
		c.Next()
	}
}
