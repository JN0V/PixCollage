import { describe, it, expect } from 'vitest';
import { isEmptyImage } from '../useExport';

// What stage.toDataURL may return: a PNG is an image; `data:,` (Chromium,
// for a canvas too large to draw), an empty string or a data url with
// nothing after its comma are none.
describe('isEmptyImage', () => {
  it.each(['data:,', '', 'data:image/png;base64,', 'data:image/png;base64, ', 'no comma'])(
    'takes %j for no image',
    (uri) => {
      expect(isEmptyImage(uri)).toBe(true);
    },
  );

  it('takes a value that is not a string for no image', () => {
    expect(isEmptyImage(undefined)).toBe(true);
    expect(isEmptyImage(null)).toBe(true);
  });

  it('takes a PNG data url for an image', () => {
    expect(isEmptyImage('data:image/png;base64,QUJD')).toBe(false);
  });
});
