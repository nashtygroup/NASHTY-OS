#!/bin/bash

# NASHTY OS Daily Database Backup Script
# Run via cron: 0 2 * * * /path/to/daily-backup.sh

set -e  # Exit on error

# Configuration
DB_PATH="./shared/database/nashty.db"
BACKUP_DIR="./backups/$(date +%Y-%m-%d)"
RETENTION_DAYS=30
LOG_FILE="./backups/backup.log"

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Logging function
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

log "${GREEN}=== Starting NASHTY OS Database Backup ===${NC}"

# Check if database exists
if [ ! -f "$DB_PATH" ]; then
    log "${RED}ERROR: Database file not found: $DB_PATH${NC}"
    exit 1
fi

# Create backup directory
mkdir -p "$BACKUP_DIR"
log "Created backup directory: $BACKUP_DIR"

# Checkpoint WAL before backup
log "Checkpointing WAL file..."
sqlite3 "$DB_PATH" "PRAGMA wal_checkpoint(FULL);" || {
    log "${RED}ERROR: WAL checkpoint failed${NC}"
    exit 1
}
log "${GREEN}✓ WAL checkpoint complete${NC}"

# Create backup with timestamp
BACKUP_FILE="$BACKUP_DIR/nashty-$(date +%H%M).db"
log "Creating backup: $BACKUP_FILE"

sqlite3 "$DB_PATH" ".backup '$BACKUP_FILE'" || {
    log "${RED}ERROR: Backup failed${NC}"
    exit 1
}
log "${GREEN}✓ Backup created successfully${NC}"

# Verify backup integrity
log "Verifying backup integrity..."
sqlite3 "$BACKUP_FILE" "PRAGMA integrity_check;" > /dev/null || {
    log "${RED}ERROR: Backup integrity check failed${NC}"
    exit 1
}
log "${GREEN}✓ Backup integrity verified${NC}"

# Get backup size
BACKUP_SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
log "Backup size: $BACKUP_SIZE"

# Compress backup
log "Compressing backup..."
tar -czf "$BACKUP_DIR.tar.gz" "$BACKUP_DIR" || {
    log "${RED}ERROR: Compression failed${NC}"
    exit 1
}
log "${GREEN}✓ Backup compressed${NC}"

# Optional: Encrypt backup (uncomment if needed)
# log "Encrypting backup..."
# gpg --encrypt --recipient admin@nashtyos.com "$BACKUP_DIR.tar.gz" || {
#     log "${RED}ERROR: Encryption failed${NC}"
#     exit 1
# }
# log "${GREEN}✓ Backup encrypted${NC}"

# Optional: Upload to cloud storage (uncomment if needed)
# log "Uploading to S3..."
# aws s3 cp "$BACKUP_DIR.tar.gz" s3://nashty-backups/ || {
#     log "${YELLOW}WARNING: S3 upload failed${NC}"
# }
# log "${GREEN}✓ Uploaded to S3${NC}"

# Cleanup old backups (keep last 30 days)
log "Cleaning up old backups (retention: ${RETENTION_DAYS} days)..."
find ./backups -type f -name "*.tar.gz" -mtime +${RETENTION_DAYS} -delete
find ./backups -type d -empty -delete
log "${GREEN}✓ Cleanup complete${NC}"

# Summary
log "${GREEN}=== Backup Complete ===${NC}"
log "Database: $DB_PATH"
log "Backup file: $BACKUP_FILE"
log "Compressed: $BACKUP_DIR.tar.gz"
log "Size: $BACKUP_SIZE"

# Exit successfully
exit 0
