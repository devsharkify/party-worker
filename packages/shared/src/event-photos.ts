/** Photos in one event's album; enough for a big meeting without filling the storage. */
export const MAX_EVENT_PHOTOS = 300;

export interface EventPhotoView {
  id: string;
  url: string;
  createdAt: string;
}

export interface EventAlbum {
  photos: EventPhotoView[];
  canManage: boolean;
}

/** One member's own photos, found by face. */
export interface MyEventPhotos {
  /** False until HQ has set up face matching on the server. */
  isAvailable: boolean;
  hasAgreed: boolean;
  events: Array<{ id: string; title: string; startsAt: string; photos: EventPhotoView[] }>;
}
