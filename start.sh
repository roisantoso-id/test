#!/bin/bash
# BantuCRM - Quick Start Script
# Requires PHP 7.4+ with SQLite extension

echo "================================================"
echo "  BantuCRM - Enterprise Service CRM v1.0"
echo "  印尼企业服务管理系统"
echo "================================================"
echo ""

# Check PHP
if ! command -v php &> /dev/null; then
    echo "Error: PHP is not installed."
    echo "Please install PHP first:"
    echo "  macOS:   brew install php"
    echo "  Ubuntu:  sudo apt install php php-sqlite3"
    echo "  Windows: Download from https://windows.php.net/"
    exit 1
fi

PHP_VERSION=$(php -r "echo PHP_MAJOR_VERSION.'.'.PHP_MINOR_VERSION;")
echo "PHP Version: $PHP_VERSION"

# Check SQLite extension
php -r "if(!extension_loaded('pdo_sqlite')){echo 'Error: pdo_sqlite extension not found\n';exit(1);}" 2>/dev/null
if [ $? -ne 0 ]; then
    echo "Error: PHP SQLite extension is required."
    echo "  Ubuntu: sudo apt install php-sqlite3"
    exit 1
fi
echo "SQLite: OK"
echo ""

# Create data directory
mkdir -p data

# Start server
PORT=${1:-8000}
echo "Starting BantuCRM on http://localhost:$PORT"
echo "Press Ctrl+C to stop"
echo ""
echo "Default login: admin / admin123"
echo ""

php -S localhost:$PORT -t .
