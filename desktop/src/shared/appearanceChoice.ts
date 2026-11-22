export type AppearanceChoice = {field:'source'|'light'|'dark'; name:string};
export type AppearanceFailure = 'unavailable'|'changed'|'unconfirmed';

export class AppearanceError extends Error {
  constructor(readonly reason:AppearanceFailure) { super(`appearance:${reason}`); }
}

export function appearanceFailureReason(error:unknown):AppearanceFailure | undefined {
  switch ((error as Error | undefined)?.message) {
    case 'appearance:unavailable': return 'unavailable';
    case 'appearance:changed': return 'changed';
    case 'appearance:unconfirmed': return 'unconfirmed';
  }
}
