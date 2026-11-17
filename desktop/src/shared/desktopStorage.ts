export const DESKTOP_STORAGE_LOCATIONS_CHANNEL = 'redeven-desktop:storage-locations';
export type DesktopStorageLocation = Readonly<{ id: string; owner: string; path: string; role: string; backup: string }>;
