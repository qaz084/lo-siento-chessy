// Links de partidas en línea: la sala va en la URL como ?sala=<id>

const ROOM_PARAM = 'sala';

/** Id de sala en la URL actual (?sala=...), o null. */
export function roomFromUrl(): string | null {
  const id = new URLSearchParams(window.location.search).get(ROOM_PARAM);
  return id && /^[A-Za-z0-9_-]{6,16}$/.test(id) ? id : null;
}

export function setRoomInUrl(id: string | null): void {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(ROOM_PARAM, id); else url.searchParams.delete(ROOM_PARAM);
  window.history.replaceState(null, '', url);
}

export function roomLink(id: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set(ROOM_PARAM, id);
  return url.toString();
}
