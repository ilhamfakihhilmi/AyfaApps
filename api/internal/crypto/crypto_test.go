package crypto

import (
	"crypto/sha256"
	"testing"
	"time"
)

func TestAES256RoundTrip(t *testing.T) {
	key := sha256.Sum256([]byte("test-key-ayfa"))
	secret := "Catatan pribadi rahasia: hadiah ulang tahun Intan Rp 1.500.000"

	enc, err := EncryptAES256(key[:], secret)
	if err != nil {
		t.Fatalf("EncryptAES256 failed: %v", err)
	}
	if enc == secret {
		t.Fatalf("ciphertext must not equal plaintext")
	}

	dec, err := DecryptAES256(key[:], enc)
	if err != nil {
		t.Fatalf("DecryptAES256 failed: %v", err)
	}
	if dec != secret {
		t.Fatalf("expected %q, got %q", secret, dec)
	}

	wrongKey := sha256.Sum256([]byte("other-key"))
	if _, err := DecryptAES256(wrongKey[:], enc); err == nil {
		t.Fatalf("expected decryption error with wrong key")
	}
}

func TestPINHashAndVerify(t *testing.T) {
	hash, err := HashPIN("246810")
	if err != nil {
		t.Fatalf("HashPIN failed: %v", err)
	}
	if !VerifyPIN(hash, "246810") {
		t.Fatalf("expected VerifyPIN to succeed for matching PIN")
	}
	if VerifyPIN(hash, "000000") {
		t.Fatalf("expected VerifyPIN to fail for wrong PIN")
	}
	if _, err := HashPIN("123"); err == nil {
		t.Fatalf("expected error for short PIN")
	}
	if _, err := HashPIN("12ab56"); err == nil {
		t.Fatalf("expected error for non-numeric PIN")
	}
}

func TestPrivateSessionToken(t *testing.T) {
	secret := "session-secret"
	token := SignPrivateSession(secret, "uid-fakih", time.Minute)

	if !VerifyPrivateSession(secret, token, "uid-fakih") {
		t.Fatalf("expected valid token for uid-fakih")
	}
	if VerifyPrivateSession(secret, token, "uid-intan") {
		t.Fatalf("token for uid-fakih must not validate for uid-intan")
	}
	if VerifyPrivateSession("wrong-secret", token, "uid-fakih") {
		t.Fatalf("token must fail with wrong secret")
	}

	expired := SignPrivateSession(secret, "uid-fakih", -time.Second)
	if VerifyPrivateSession(secret, expired, "uid-fakih") {
		t.Fatalf("expired token must be rejected")
	}
}
