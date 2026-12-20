package ai

import (
	"os"

	"golang.org/x/sys/windows"
)

const taskFileReadFlags = os.O_RDONLY

func singleForkFileLink(file *os.File, _ os.FileInfo) bool {
	var stat windows.ByHandleFileInformation
	return windows.GetFileInformationByHandle(windows.Handle(file.Fd()), &stat) == nil && stat.NumberOfLinks == 1
}
