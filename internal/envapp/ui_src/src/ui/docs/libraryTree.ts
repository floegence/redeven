import type { Folder, Space, Summary } from './workspace';

export type Branch = Folder & { parent: string; children: string[]; space?: Space; role?: Space['role'] };

// Personal organization is private. A team file can also have a personal
// folder. Give it one home here without changing its permissions or origin.
export function libraryTree(rows: Summary[], folders: Folder[], spaces: Space[]) {
  const branches = new Map<string, Branch>();
  const files = new Map<string, string[]>();
  const home = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const folder of folders) branches.set(folder.id, { ...folder, parent: '', children: [] });
  for (const space of spaces) {
    const key = 's:' + space.id;
    branches.set(key, {
      id: key,
      name: space.name,
      parent: '',
      space,
      role: space.role,
      children: space.folders.map((f) => 'f:' + f.id),
    });
    for (const folder of space.folders) {
      const id = 'f:' + folder.id;
      branches.set(id, { ...folder, id, parent: key, children: [] });
    }
  }
  for (const row of rows) {
    const team = row.space && branches.get('s:' + row.space);
    const shared = row.team_folder && branches.get('f:' + row.team_folder);
    const key =
      row.folder && branches.has(row.folder)
        ? row.folder
        : team
          ? shared && shared.parent === team.id
            ? shared.id
            : team.id
          : '';
    home.set(row.id, key);
    if (!files.has(key)) files.set(key, []);
    files.get(key)!.push(row.id);
    for (let id = key; id; id = branches.get(id)!.parent) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return { branches, files, home, counts };
}
