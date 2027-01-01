/** All files of one event's album, so deleting the event can delete them together. */
export const eventPhotoFolder = (eventId: string): string => `event-photos/${eventId}`;
