//go:build !darwin && !linux

package ai

import "os"

func lockBrowserCache(*os.Root) (func(), error) { return nil, errManagedBrowserInUse }
