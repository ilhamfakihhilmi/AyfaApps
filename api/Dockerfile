FROM golang:1.26-alpine AS builder
WORKDIR /app
ENV GOTOOLCHAIN=auto

RUN apk add --no-cache ca-certificates tzdata
COPY go.mod go.sum* ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /ayfa-server ./cmd/server

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
ENV TZ=Asia/Jakarta
ENV PORT=8080
WORKDIR /app
COPY --from=builder /ayfa-server /app/ayfa-server
EXPOSE 8080
CMD ["/app/ayfa-server"]
