package main

import (
	"context"
	"log"

	firebase "firebase.google.com/go/v4"
	"firebase.google.com/go/v4/auth"
	"github.com/gin-gonic/gin"

	"ayfa-api/internal/config"
	"ayfa-api/internal/handler"
	"ayfa-api/internal/repository"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Gagal memuat konfigurasi: %v", err)
	}

	var (
		store  repository.Store
		fbAuth *auth.Client
	)

	if cfg.AppMode == "firebase" {
		ctx := context.Background()
		fbCfg := &firebase.Config{ProjectID: cfg.FirebaseProjectID}
		app, err := firebase.NewApp(ctx, fbCfg)
		if err != nil {
			log.Fatalf("Gagal inisialisasi Firebase App: %v", err)
		}
		fbAuth, err = app.Auth(ctx)
		if err != nil {
			log.Fatalf("Gagal inisialisasi Firebase Auth: %v", err)
		}
		fsClient, err := app.Firestore(ctx)
		if err != nil {
			log.Fatalf("Gagal inisialisasi Firestore: %v", err)
		}
		defer func() { _ = fsClient.Close() }()
		store = repository.NewFirestoreStore(fsClient)
		gin.SetMode(gin.ReleaseMode)
		log.Println("AyFa API berjalan dalam mode FIREBASE")
	} else {
		store = repository.NewMemoryStore(cfg.DataFile, true)
		log.Printf("AyFa API berjalan dalam mode DEV LOKAL (data: %s)", cfg.DataFile)
	}

	router := handler.BuildRouter(cfg, store, fbAuth)
	log.Printf("Server mendengarkan di http://localhost:%s/api/v1", cfg.Port)
	if err := router.Run(":" + cfg.Port); err != nil {
		log.Fatalf("Server berhenti: %v", err)
	}
}
