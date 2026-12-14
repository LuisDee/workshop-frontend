import { expect, test } from 'vitest';
import { videosWithoutPoster } from '../../scripts/lighthouse.mjs';

test('a video with a poster is not reported', () => {
  expect(
    videosWithoutPoster('<video src="/a.mp4" poster="/a.jpg" muted></video>'),
  ).toEqual([]);
});

test('a video without a poster, or with an empty one, is reported', () => {
  const html =
    '<p>x</p><video src="/a.mp4" muted></video><VIDEO\n poster="">\n</VIDEO><video poster=/b.jpg></video>';
  expect(videosWithoutPoster(html)).toHaveLength(2);
});

test('a page with no video reports nothing, and a data-poster attribute is no poster', () => {
  expect(videosWithoutPoster('<img src="/a.jpg">')).toEqual([]);
  expect(
    videosWithoutPoster('<video data-poster="/a.jpg"></video>'),
  ).toHaveLength(1);
});

test('the word poster inside another attribute value is no poster', () => {
  expect(
    videosWithoutPoster(
      '<video title=\'intro poster="/x.jpg"\' src="/a.mp4"></video>',
    ),
  ).toHaveLength(1);
});
