package logger

import (
	"log"
	"os"
)

func New() *log.Logger {
	return log.New(os.Stdout, "[grokipedia] ", log.LstdFlags|log.Lmicroseconds|log.Lshortfile)
}
