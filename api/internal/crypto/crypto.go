package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

// EncryptBytesAES256 encrypts arbitrary bytes using AES-256-GCM with a random 12-byte nonce.
func EncryptBytesAES256(key, plaintext []byte) ([]byte, error) {
	if len(key) != 32 {
		return nil, errors.New("kunci enkripsi harus 32 byte")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, plaintext, nil), nil
}

// DecryptBytesAES256 decrypts raw AES-256-GCM ciphertext bytes.
func DecryptBytesAES256(key, raw []byte) ([]byte, error) {
	if len(key) != 32 {
		return nil, errors.New("kunci enkripsi harus 32 byte")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonceSize := gcm.NonceSize()
	if len(raw) < nonceSize {
		return nil, errors.New("data terenkripsi tidak valid")
	}
	nonce, ciphertext := raw[:nonceSize], raw[nonceSize:]
	plaintext, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return nil, err
	}
	return plaintext, nil
}

// EncryptAES256 encrypts plaintext using AES-256-GCM with a random 12-byte nonce.
func EncryptAES256(key []byte, plaintext string) (string, error) {
	if len(key) != 32 {
		return "", errors.New("kunci enkripsi harus 32 byte")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	ciphertext := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(ciphertext), nil
}

// DecryptAES256 decrypts base64-encoded AES-256-GCM ciphertext.
func DecryptAES256(key []byte, ciphertextB64 string) (string, error) {
	if len(key) != 32 {
		return "", errors.New("kunci enkripsi harus 32 byte")
	}
	raw, err := base64.StdEncoding.DecodeString(ciphertextB64)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonceSize := gcm.NonceSize()
	if len(raw) < nonceSize {
		return "", errors.New("data terenkripsi tidak valid")
	}
	nonce, ciphertext := raw[:nonceSize], raw[nonceSize:]
	plaintext, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", err
	}
	return string(plaintext), nil
}

// HashPIN hashes a 6-digit PIN using bcrypt.
func HashPIN(pin string) (string, error) {
	if len(pin) != 6 {
		return "", errors.New("PIN harus terdiri dari 6 angka")
	}
	for _, r := range pin {
		if r < '0' || r > '9' {
			return "", errors.New("PIN hanya boleh berisi angka")
		}
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(pin), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(hashed), nil
}

// VerifyPIN compares a bcrypt hash with a plaintext PIN.
func VerifyPIN(hash, pin string) bool {
	if hash == "" || pin == "" {
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pin)) == nil
}

// HashPassword hashes a user account password (minimum 6 characters) using bcrypt.
func HashPassword(password string) (string, error) {
	if len(strings.TrimSpace(password)) < 6 {
		return "", errors.New("kata sandi minimal 6 karakter")
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(hashed), nil
}

// VerifyPassword compares a bcrypt password hash with a plaintext password.
func VerifyPassword(hash, password string) bool {
	if hash == "" || password == "" {
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

// SignPrivateSession issues an HMAC-SHA256 signed session token scoped strictly to uid.
func SignPrivateSession(secret, uid string, ttl time.Duration) string {
	exp := time.Now().Add(ttl).Unix()
	payload := fmt.Sprintf("%s|%d", uid, exp)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	sig := hex.EncodeToString(mac.Sum(nil))
	return base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf("%s|%s", payload, sig)))
}

// VerifyPrivateSession verifies signature, expiry, and exact uid match.
func VerifyPrivateSession(secret, token, expectedUID string) bool {
	if secret == "" || token == "" || expectedUID == "" {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return false
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 3 {
		return false
	}
	uid, expStr, sigHex := parts[0], parts[1], parts[2]
	if uid != expectedUID {
		return false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || time.Now().Unix() > exp {
		return false
	}
	payload := fmt.Sprintf("%s|%s", uid, expStr)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	expectedSig := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(sigHex), []byte(expectedSig))
}
