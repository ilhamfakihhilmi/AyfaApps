package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"strings"
	"time"
)

const (
	gdriveScopeFile  = "https://www.googleapis.com/auth/drive.file"
	gdriveScopeEmail = "https://www.googleapis.com/auth/userinfo.email"
)

type DriveFile struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Size         int64     `json:"size,string"`
	MimeType     string    `json:"mimeType,omitempty"`
	CreatedTime  time.Time `json:"createdTime"`
	ModifiedTime time.Time `json:"modifiedTime,omitempty"`
	WebViewLink  string    `json:"webViewLink,omitempty"`
}

type GoogleDriveClient struct {
	HTTP          *http.Client
	AuthBaseURL   string
	TokenURL      string
	APIBaseURL    string
	UploadBaseURL string
	UserInfoURL   string
}

func NewGoogleDriveClient() *GoogleDriveClient {
	return &GoogleDriveClient{
		HTTP:          &http.Client{Timeout: 45 * time.Second},
		AuthBaseURL:   "https://accounts.google.com/o/oauth2/v2/auth",
		TokenURL:      "https://oauth2.googleapis.com/token",
		APIBaseURL:    "https://www.googleapis.com/drive/v3",
		UploadBaseURL: "https://www.googleapis.com/upload/drive/v3",
		UserInfoURL:   "https://www.googleapis.com/oauth2/v2/userinfo",
	}
}

func (c *GoogleDriveClient) httpClient() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return http.DefaultClient
}

func (c *GoogleDriveClient) BuildAuthURL(clientID, redirectURI, state string) string {
	q := url.Values{}
	q.Set("client_id", clientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("response_type", "code")
	q.Set("scope", gdriveScopeFile+" "+gdriveScopeEmail)
	q.Set("access_type", "offline")
	q.Set("prompt", "consent")
	q.Set("include_granted_scopes", "true")
	q.Set("state", state)
	return c.AuthBaseURL + "?" + q.Encode()
}

func (c *GoogleDriveClient) ExchangeCode(ctx context.Context, clientID, clientSecret, redirectURI, code string) (refreshToken, accessToken, email string, err error) {
	form := url.Values{}
	form.Set("code", code)
	form.Set("client_id", clientID)
	form.Set("client_secret", clientSecret)
	form.Set("redirect_uri", redirectURI)
	form.Set("grant_type", "authorization_code")

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", "", "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	res, err := c.httpClient().Do(req)
	if err != nil {
		return "", "", "", fmt.Errorf("gagal menukar kode OAuth Google: %w", err)
	}
	defer res.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", "", "", fmt.Errorf("Google OAuth menolak pertukaran kode (%d): %s", res.StatusCode, strings.TrimSpace(string(body)))
	}

	var parsed struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", "", "", err
	}
	if parsed.AccessToken == "" {
		return "", "", "", errors.New("access_token dari Google kosong")
	}

	if uEmail, err := c.fetchUserEmail(ctx, parsed.AccessToken); err == nil {
		email = uEmail
	}
	return parsed.RefreshToken, parsed.AccessToken, email, nil
}

func (c *GoogleDriveClient) fetchUserEmail(ctx context.Context, accessToken string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.UserInfoURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	res, err := c.httpClient().Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", fmt.Errorf("userinfo %d", res.StatusCode)
	}
	var info struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(res.Body).Decode(&info); err != nil {
		return "", err
	}
	return info.Email, nil
}

func (c *GoogleDriveClient) RefreshAccessToken(ctx context.Context, clientID, clientSecret, refreshToken string) (string, error) {
	if strings.TrimSpace(refreshToken) == "" {
		return "", errors.New("refresh token Google Drive kosong")
	}
	form := url.Values{}
	form.Set("client_id", clientID)
	form.Set("client_secret", clientSecret)
	form.Set("refresh_token", refreshToken)
	form.Set("grant_type", "refresh_token")

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	res, err := c.httpClient().Do(req)
	if err != nil {
		return "", fmt.Errorf("gagal memperbarui token Google Drive: %w", err)
	}
	defer res.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", fmt.Errorf("gagal refresh token Google (%d): %s", res.StatusCode, strings.TrimSpace(string(body)))
	}

	var parsed struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", err
	}
	if parsed.AccessToken == "" {
		return "", errors.New("access_token hasil refresh kosong")
	}
	return parsed.AccessToken, nil
}

func (c *GoogleDriveClient) EnsureFolder(ctx context.Context, accessToken, existingID, folderName string) (string, error) {
	folderName = strings.TrimSpace(folderName)
	if folderName == "" {
		folderName = "AyFa-Backups"
	}

	if id := strings.TrimSpace(existingID); id != "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.APIBaseURL+"/files/"+url.PathEscape(id)+"?fields=id,name,mimeType,trashed", nil)
		if err == nil {
			req.Header.Set("Authorization", "Bearer "+accessToken)
			if res, doErr := c.httpClient().Do(req); doErr == nil {
				var meta struct {
					ID       string `json:"id"`
					MimeType string `json:"mimeType"`
					Trashed  bool   `json:"trashed"`
				}
				_ = json.NewDecoder(res.Body).Decode(&meta)
				res.Body.Close()
				if res.StatusCode == http.StatusOK && meta.ID != "" && !meta.Trashed && meta.MimeType == "application/vnd.google-apps.folder" {
					return meta.ID, nil
				}
			}
		}
	}

	// Search by name
	escaped := strings.ReplaceAll(folderName, "'", "\\'")
	q := url.Values{}
	q.Set("q", fmt.Sprintf("name = '%s' and mimeType = 'application/vnd.google-apps.folder' and trashed = false", escaped))
	q.Set("fields", "files(id,name)")
	q.Set("pageSize", "1")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.APIBaseURL+"/files?"+q.Encode(), nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	res, err := c.httpClient().Do(req)
	if err != nil {
		return "", fmt.Errorf("gagal mencari folder Google Drive: %w", err)
	}
	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	res.Body.Close()
	if res.StatusCode >= 200 && res.StatusCode < 300 {
		var list struct {
			Files []struct {
				ID string `json:"id"`
			} `json:"files"`
		}
		if err := json.Unmarshal(body, &list); err == nil && len(list.Files) > 0 && list.Files[0].ID != "" {
			return list.Files[0].ID, nil
		}
	}

	// Create folder
	metaPayload, _ := json.Marshal(map[string]any{
		"name":     folderName,
		"mimeType": "application/vnd.google-apps.folder",
	})
	createReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.APIBaseURL+"/files?fields=id", bytes.NewReader(metaPayload))
	if err != nil {
		return "", err
	}
	createReq.Header.Set("Authorization", "Bearer "+accessToken)
	createReq.Header.Set("Content-Type", "application/json")
	createRes, err := c.httpClient().Do(createReq)
	if err != nil {
		return "", fmt.Errorf("gagal membuat folder Google Drive: %w", err)
	}
	defer createRes.Body.Close()
	createBody, _ := io.ReadAll(io.LimitReader(createRes.Body, 1<<20))
	if createRes.StatusCode < 200 || createRes.StatusCode >= 300 {
		return "", fmt.Errorf("gagal membuat folder '%s' (%d): %s", folderName, createRes.StatusCode, strings.TrimSpace(string(createBody)))
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(createBody, &created); err != nil || created.ID == "" {
		return "", errors.New("ID folder Google Drive kosong")
	}
	return created.ID, nil
}

func (c *GoogleDriveClient) UploadFile(ctx context.Context, accessToken, folderID, fileName, mimeType string, content []byte) (*DriveFile, error) {
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	meta := map[string]any{
		"name": fileName,
	}
	if strings.TrimSpace(folderID) != "" {
		meta["parents"] = []string{folderID}
	}
	metaJSON, err := json.Marshal(meta)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)

	metaHdr := make(textproto.MIMEHeader)
	metaHdr.Set("Content-Type", "application/json; charset=UTF-8")
	metaPart, err := mw.CreatePart(metaHdr)
	if err != nil {
		return nil, err
	}
	if _, err := metaPart.Write(metaJSON); err != nil {
		return nil, err
	}

	fileHdr := make(textproto.MIMEHeader)
	fileHdr.Set("Content-Type", mimeType)
	filePart, err := mw.CreatePart(fileHdr)
	if err != nil {
		return nil, err
	}
	if _, err := filePart.Write(content); err != nil {
		return nil, err
	}
	if err := mw.Close(); err != nil {
		return nil, err
	}

	endpoint := c.UploadBaseURL + "/files?uploadType=multipart&fields=id,name,size,mimeType,createdTime,modifiedTime,webViewLink"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, &buf)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Content-Type", "multipart/related; boundary="+mw.Boundary())

	res, err := c.httpClient().Do(req)
	if err != nil {
		return nil, fmt.Errorf("gagal mengunggah backup ke Google Drive: %w", err)
	}
	defer res.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, fmt.Errorf("upload Google Drive gagal (%d): %s", res.StatusCode, strings.TrimSpace(string(body)))
	}

	var file DriveFile
	if err := json.Unmarshal(body, &file); err != nil {
		return nil, err
	}
	if file.Size == 0 {
		file.Size = int64(len(content))
	}
	return &file, nil
}

func (c *GoogleDriveClient) ListFiles(ctx context.Context, accessToken, folderID string, limit int) ([]DriveFile, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	queryParts := []string{"trashed = false", "name contains '.ayfa.bak'"}
	if strings.TrimSpace(folderID) != "" {
		escaped := strings.ReplaceAll(folderID, "'", "\\'")
		queryParts = append(queryParts, fmt.Sprintf("'%s' in parents", escaped))
	}
	q := url.Values{}
	q.Set("q", strings.Join(queryParts, " and "))
	q.Set("orderBy", "createdTime desc")
	q.Set("pageSize", fmt.Sprintf("%d", limit))
	q.Set("fields", "files(id,name,size,mimeType,createdTime,modifiedTime,webViewLink)")

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.APIBaseURL+"/files?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	res, err := c.httpClient().Do(req)
	if err != nil {
		return nil, fmt.Errorf("gagal mengambil daftar backup di Google Drive: %w", err)
	}
	defer res.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, fmt.Errorf("list Google Drive gagal (%d): %s", res.StatusCode, strings.TrimSpace(string(body)))
	}

	var parsed struct {
		Files []DriveFile `json:"files"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	if parsed.Files == nil {
		parsed.Files = []DriveFile{}
	}
	return parsed.Files, nil
}

func (c *GoogleDriveClient) DownloadFile(ctx context.Context, accessToken, fileID string) ([]byte, error) {
	if strings.TrimSpace(fileID) == "" {
		return nil, errors.New("fileId Google Drive kosong")
	}
	endpoint := c.APIBaseURL + "/files/" + url.PathEscape(fileID) + "?alt=media"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	res, err := c.httpClient().Do(req)
	if err != nil {
		return nil, fmt.Errorf("gagal mengunduh backup dari Google Drive: %w", err)
	}
	defer res.Body.Close()

	const maxDownloadBytes = 30 << 20 // 30 MB safety cap
	body, err := io.ReadAll(io.LimitReader(res.Body, maxDownloadBytes+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxDownloadBytes {
		return nil, errors.New("ukuran file backup melebihi batas 30 MB")
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, fmt.Errorf("download Google Drive gagal (%d): %s", res.StatusCode, strings.TrimSpace(string(body)))
	}
	return body, nil
}

func (c *GoogleDriveClient) DeleteFile(ctx context.Context, accessToken, fileID string) error {
	if strings.TrimSpace(fileID) == "" {
		return nil
	}
	endpoint := c.APIBaseURL + "/files/" + url.PathEscape(fileID)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	res, err := c.httpClient().Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound || (res.StatusCode >= 200 && res.StatusCode < 300) {
		return nil
	}
	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<16))
	return fmt.Errorf("hapus file Google Drive gagal (%d): %s", res.StatusCode, strings.TrimSpace(string(body)))
}
