package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type stubMemberStore struct {
	repository.Store
	isMember bool
	err      error
}

func (s *stubMemberStore) IsFamilyMember(_ context.Context, _, _ string) (bool, error) {
	return s.isMember, s.err
}

func TestFamilyMemberMiddlewareErrors(t *testing.T) {
	gin.SetMode(gin.TestMode)

	cases := []struct {
		name     string
		isMember bool
		err      error
		wantCode int
		wantBody string
	}{
		{
			name:     "firestore quota exceeded returns 503 not forbidden",
			err:      status.Error(codes.ResourceExhausted, "Quota exceeded."),
			wantCode: http.StatusServiceUnavailable,
			wantBody: "QUOTA_EXCEEDED",
		},
		{
			name:     "generic db error returns 503",
			err:      errors.New("deadline exceeded"),
			wantCode: http.StatusServiceUnavailable,
			wantBody: "DB_UNAVAILABLE",
		},
		{
			name:     "not a member returns 403",
			isMember: false,
			err:      nil,
			wantCode: http.StatusForbidden,
			wantBody: "Anda bukan anggota ruang keluarga ini",
		},
		{
			name:     "member allowed returns 200",
			isMember: true,
			err:      nil,
			wantCode: http.StatusOK,
			wantBody: "ok",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := gin.New()
			r.Use(func(c *gin.Context) {
				c.Set(CtxUserKey, &domain.User{UID: "u-1", DisplayName: "Fakih"})
				c.Next()
			})
			r.GET("/families/:familyId/test", FamilyMember(&stubMemberStore{isMember: tc.isMember, err: tc.err}), func(c *gin.Context) {
				c.String(http.StatusOK, "ok")
			})
			req := httptest.NewRequest(http.MethodGet, "/families/fam-1/test", nil)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.wantCode {
				t.Fatalf("got status %d (%s), want %d", w.Code, w.Body.String(), tc.wantCode)
			}
			if !strings.Contains(w.Body.String(), tc.wantBody) {
				t.Fatalf("expected body to contain %q, got %q", tc.wantBody, w.Body.String())
			}
		})
	}
}
