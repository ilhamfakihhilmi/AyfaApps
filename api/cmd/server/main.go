package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"log"
	"strings"

	firebase "firebase.google.com/go/v4"
	"firebase.google.com/go/v4/auth"
	"github.com/gin-gonic/gin"
	"google.golang.org/api/option"

	"ayfa-api/internal/config"
	"ayfa-api/internal/handler"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/service"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Gagal memuat konfigurasi: %v", err)
	}

	var (
		store  repository.Store
		fbAuth *auth.Client
		pusher service.FCMPusher
	)

	if cfg.AppMode == "firebase" {
		ctx := context.Background()
		projectID := cfg.FirebaseProjectID
		var opts []option.ClientOption

		if rawCred := strings.TrimSpace(cfg.FirebaseCredentialsJSON); rawCred != "" {
			var credBytes []byte
			if strings.HasPrefix(rawCred, "{") {
				credBytes = []byte(rawCred)
			} else {
				decoded, decErr := base64.StdEncoding.DecodeString(rawCred)
				if decErr != nil {
					log.Fatalf("FIREBASE_CREDENTIALS_JSON bukan JSON atau base64 valid: %v", decErr)
				}
				credBytes = decoded
			}
			if projectID == "" {
				var parsed struct {
					ProjectID string `json:"project_id"`
				}
				if json.Unmarshal(credBytes, &parsed) == nil && parsed.ProjectID != "" {
					projectID = parsed.ProjectID
				}
			}
			opts = append(opts, option.WithCredentialsJSON(credBytes))
		}

		fbCfg := &firebase.Config{ProjectID: projectID}
		app, err := firebase.NewApp(ctx, fbCfg, opts...)
		if err != nil {
			log.Fatalf("Gagal inisialisasi Firebase App: %v", err)
		}
		fbAuth, err = app.Auth(ctx)
		if err != nil {
			log.Fatalf("Gagal inisialisasi Firebase Auth: %v", err)
		}
		if fbMsg, msgErr := app.Messaging(ctx); msgErr == nil {
			pusher = service.NewFirebaseFCMPusher(fbMsg)
		} else {
			log.Printf("Peringatan: FCM Messaging tidak aktif: %v", msgErr)
		}
		if cfg.DatabaseURL != "" {
			pgStore, pgErr := repository.NewPostgresStore(ctx, cfg.DatabaseURL)
			if pgErr != nil {
				log.Fatalf("Gagal inisialisasi Neon Postgres: %v", pgErr)
			}
			defer pgStore.Close()
			store = pgStore
			gin.SetMode(gin.ReleaseMode)
			log.Println("AyFa API berjalan dalam mode FIREBASE AUTH + NEON POSTGRES")
		} else {
			fsClient, fsErr := app.Firestore(ctx)
			if fsErr != nil {
				log.Fatalf("Gagal inisialisasi Firestore: %v", fsErr)
			}
			defer func() { _ = fsClient.Close() }()
			store = repository.NewFirestoreStore(fsClient)
			gin.SetMode(gin.ReleaseMode)
			log.Println("AyFa API berjalan dalam mode FIREBASE")
		}
	} else {
		store = repository.NewMemoryStore(cfg.DataFile, true)
		log.Printf("AyFa API berjalan dalam mode DEV LOKAL (data: %s)", cfg.DataFile)
	}

	router := handler.BuildRouterWithMessaging(cfg, store, fbAuth, pusher)
	log.Printf("Server mendengarkan di http://localhost:%s/api/v1", cfg.Port)
	if err := router.Run(":" + cfg.Port); err != nil {
		log.Fatalf("Server berhenti: %v", err)
	}
}
