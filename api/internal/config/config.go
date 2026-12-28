package config

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Port                    string
	AppMode                 string // "dev" or "firebase"
	DataFile                string
	CORSOrigin              string
	FrontendURL             string
	EncryptionKey           []byte
	PrivateSessionSecret    string
	CloudTasksSecret        string
	SchedulerEnqueueURL     string
	FirebaseProjectID       string
	FirebaseCredentialsJSON string
	DatabaseURL             string
	GeminiAPIKey            string
	GeminiModel             string
	VAPIDPublicKey          string
	VAPIDPrivateKey         string
	VAPIDSubject            string
	GDriveClientID          string
	GDriveClientSecret      string
	GDriveRedirectURI       string
	GDriveRefreshToken      string
	GDriveFolderID          string
	GDriveFolderName        string
	GDriveRetentionDays     int
}

func Load() (*Config, error) {
	_ = godotenv.Load()

	mode := strings.ToLower(strings.TrimSpace(getEnv("APP_MODE", "dev")))
	if mode != "dev" && mode != "firebase" {
		return nil, fmt.Errorf("APP_MODE tidak valid: %s (gunakan 'dev' atau 'firebase')", mode)
	}

	encKeyHex := strings.TrimSpace(os.Getenv("ENCRYPTION_KEY"))
	var encKey []byte
	if encKeyHex != "" {
		decoded, err := hex.DecodeString(encKeyHex)
		if err != nil || len(decoded) != 32 {
			return nil, fmt.Errorf("ENCRYPTION_KEY harus berupa 64 karakter hex (32 byte untuk AES-256)")
		}
		encKey = decoded
	} else if mode == "firebase" {
		return nil, fmt.Errorf("ENCRYPTION_KEY wajib diisi saat APP_MODE=firebase")
	} else {
		sum := sha256.Sum256([]byte("ayfa-local-dev-encryption-key-change-in-production"))
		encKey = sum[:]
	}

	sessionSecret := strings.TrimSpace(os.Getenv("PRIVATE_SESSION_SECRET"))
	if sessionSecret == "" {
		if mode == "firebase" {
			return nil, fmt.Errorf("PRIVATE_SESSION_SECRET wajib diisi saat APP_MODE=firebase")
		}
		sessionSecret = "ayfa-local-dev-private-session-secret"
	}

	cloudTasksSecret := strings.TrimSpace(os.Getenv("CLOUD_TASKS_SECRET"))
	if cloudTasksSecret == "" && mode == "dev" {
		cloudTasksSecret = sessionSecret
	}

	corsOrigin := getEnv("CORS_ORIGIN", "http://localhost:5173")
	frontendURL := strings.TrimRight(strings.TrimSpace(os.Getenv("FRONTEND_URL")), "/")
	if frontendURL == "" {
		firstCORS := strings.TrimSpace(strings.Split(corsOrigin, ",")[0])
		if firstCORS != "" && firstCORS != "*" {
			frontendURL = strings.TrimRight(firstCORS, "/")
		} else if mode == "firebase" {
			frontendURL = "https://ayfa-apps.vercel.app"
		} else {
			frontendURL = "http://localhost:5173"
		}
	}

	defaultRedirectURI := "http://localhost:8080/api/v1/backup/gdrive/callback"
	if mode == "firebase" {
		defaultRedirectURI = "https://ayfa-api.vercel.app/api/v1/backup/gdrive/callback"
	}

	retentionDays := 14
	if raw := strings.TrimSpace(os.Getenv("GDRIVE_RETENTION_DAYS")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			retentionDays = n
		}
	}
	if retentionDays < 3 {
		retentionDays = 3
	} else if retentionDays > 90 {
		retentionDays = 90
	}

	return &Config{
		Port:                    getEnv("PORT", "8080"),
		AppMode:                 mode,
		DataFile:                getEnv("DATA_FILE", "./data/ayfa-dev.json"),
		CORSOrigin:              corsOrigin,
		FrontendURL:             frontendURL,
		EncryptionKey:           encKey,
		PrivateSessionSecret:    sessionSecret,
		CloudTasksSecret:        cloudTasksSecret,
		SchedulerEnqueueURL:     strings.TrimSpace(os.Getenv("SCHEDULER_ENQUEUE_URL")),
		FirebaseProjectID:       strings.TrimSpace(os.Getenv("FIREBASE_PROJECT_ID")),
		FirebaseCredentialsJSON: strings.TrimSpace(os.Getenv("FIREBASE_CREDENTIALS_JSON")),
		DatabaseURL:             firstNonEmptyEnv("DATABASE_URL", "POSTGRES_URL"),
		GeminiAPIKey:            strings.TrimSpace(os.Getenv("GEMINI_API_KEY")),
		GeminiModel:             getEnv("GEMINI_MODEL", "gemini-2.5-flash"),
		VAPIDPublicKey:          strings.TrimSpace(os.Getenv("VAPID_PUBLIC_KEY")),
		VAPIDPrivateKey:         strings.TrimSpace(os.Getenv("VAPID_PRIVATE_KEY")),
		VAPIDSubject:            getEnv("VAPID_SUBJECT", "mailto:noreply@ayfa.app"),
		GDriveClientID:          strings.TrimSpace(os.Getenv("GDRIVE_CLIENT_ID")),
		GDriveClientSecret:      strings.TrimSpace(os.Getenv("GDRIVE_CLIENT_SECRET")),
		GDriveRedirectURI:       getEnv("GDRIVE_REDIRECT_URI", defaultRedirectURI),
		GDriveRefreshToken:      strings.TrimSpace(os.Getenv("GDRIVE_REFRESH_TOKEN")),
		GDriveFolderID:          strings.TrimSpace(os.Getenv("GDRIVE_FOLDER_ID")),
		GDriveFolderName:        getEnv("GDRIVE_FOLDER_NAME", "AyFa-Backups"),
		GDriveRetentionDays:     retentionDays,
	}, nil
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func firstNonEmptyEnv(keys ...string) string {
	for _, k := range keys {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	return ""
}
