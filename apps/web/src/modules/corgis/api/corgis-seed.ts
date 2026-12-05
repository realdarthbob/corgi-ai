import type { CorgiDetail } from '@corgi-ai/shared';

type Breed = CorgiDetail['breed'];

function corgi(
  slug: string,
  name: string,
  breed: Breed,
  birthDate: string | null,
  description: string,
  createdAt: string,
  imageUrl: string | null = null
): CorgiDetail {
  return {
    id: `corgi-${slug}`,
    name,
    breed,
    birthDate,
    description,
    imageUrl,
    createdAt,
    updatedAt: createdAt.replace('T09', 'T17')
  };
}

export const corgisSeed: CorgiDetail[] = [
  corgi(
    'waffles',
    'Waffles',
    'pembroke',
    '2021-03-14',
    'Fluffy tri-colour pembroke who herds the vacuum cleaner.',
    '2026-10-01T09:00:00Z',
    'https://images.example.com/corgis/waffles.jpg'
  ),
  corgi(
    'nugget',
    'Nugget',
    'pembroke',
    '2022-07-02',
    'Treat-motivated and will do anything for a biscuit.',
    '2026-10-02T09:00:00Z'
  ),
  corgi(
    'maple',
    'Maple',
    'cardigan',
    '2020-11-20',
    'Calm cardigan with a brindle coat and a love of long walks.',
    '2026-10-03T09:00:00Z'
  ),
  corgi(
    'mochi',
    'Mochi',
    'pembroke',
    null,
    'Rescue corgi, birthday unknown, extremely fluffy.',
    '2026-10-04T09:00:00Z'
  ),
  corgi(
    'biscuit',
    'Biscuit',
    'pembroke',
    '2023-01-09',
    'Red and white pembroke who sleeps in a laundry basket.',
    '2026-10-05T09:00:00Z'
  ),
  corgi(
    'pepper',
    'Pepper',
    'cardigan',
    '2019-05-30',
    'Senior corgi on a joint supplement.',
    '2026-10-06T09:00:00Z'
  ),
  corgi(
    'sprout',
    'Sprout',
    null,
    '2024-02-11',
    'Puppy still growing into his ears.',
    '2026-10-07T09:00:00Z'
  ),
  corgi(
    'cocoa',
    'Cocoa',
    'cardigan',
    '2021-09-25',
    'Chocolate-coloured cardigan, 100% good girl.',
    '2026-10-08T09:00:00Z'
  ),
  corgi(
    'peanut',
    'Peanut',
    'pembroke',
    '2022-12-01',
    'Allergic to chicken, eats a fish-based diet.',
    '2026-10-09T09:00:00Z'
  ),
  corgi(
    'ziggy',
    'Ziggy',
    'pembroke',
    '2020-06-18',
    'Agility champion with a lightning-bolt blaze.',
    '2026-10-10T09:00:00Z'
  ),
  corgi(
    'bean',
    'Bean',
    'cardigan',
    null,
    'Shy at first, then does zoomies for an hour.',
    '2026-10-11T09:00:00Z'
  ),
  corgi(
    'clover',
    'Clover',
    'pembroke',
    '2023-04-04',
    'Fully vaccinated, microchipped and fluffy.',
    '2026-10-12T09:00:00Z'
  ),
  corgi(
    'toast',
    'Toast',
    'pembroke',
    '2021-08-08',
    'Golden pembroke, loves the beach.',
    '2026-10-13T09:00:00Z'
  ),
  corgi(
    'pudding',
    'Pudding',
    'cardigan',
    '2018-10-10',
    'Retired show dog with a very long pedigree.',
    '2026-10-14T09:00:00Z'
  ),
  corgi(
    'ginger',
    'Ginger',
    'pembroke',
    '2022-03-03',
    'Barks at the mail carrier every day at noon.',
    '2026-10-15T09:00:00Z'
  ),
  corgi(
    'murphy',
    'Murphy',
    'cardigan',
    '2020-02-29',
    'Blue merle, one blue eye and one brown.',
    '2026-10-16T09:00:00Z'
  ),
  corgi(
    'olive',
    'Olive',
    'pembroke',
    '2023-06-21',
    'Follows the kids around the garden.',
    '2026-10-17T09:00:00Z'
  ),
  corgi(
    'rusty',
    'Rusty',
    'pembroke',
    '2019-12-12',
    'On a weight-management feeding plan.',
    '2026-10-18T09:00:00Z'
  ),
  corgi(
    'sunny',
    'Sunny',
    null,
    null,
    'Newly adopted, breed to be confirmed by the vet.',
    '2026-10-19T09:00:00Z'
  ),
  corgi(
    'tofu',
    'Tofu',
    'pembroke',
    '2021-01-15',
    'Sable pembroke with a white chest.',
    '2026-10-20T09:00:00Z'
  ),
  corgi(
    'bagel',
    'Bagel',
    'cardigan',
    '2022-05-05',
    'Loves rolling in the snow.',
    '2026-10-21T09:00:00Z'
  ),
  corgi(
    'churro',
    'Churro',
    'pembroke',
    '2023-09-09',
    'Tail not docked, wiggles all over.',
    '2026-10-22T09:00:00Z'
  ),
  corgi(
    'dumpling',
    'Dumpling',
    'pembroke',
    '2020-10-31',
    'Born on Halloween, 50% off treats.',
    '2026-10-23T09:00:00Z'
  ),
  corgi(
    'pretzel',
    'Pretzel',
    'cardigan',
    '2021-04-17',
    'Twists into a pretzel when sleeping.',
    '2026-10-24T09:00:00Z'
  ),
  corgi(
    'marmalade',
    'Marmalade',
    'pembroke',
    '2022-08-23',
    'Orange-tinted coat, very fluffy tail.',
    '2026-10-24T09:00:00Z'
  )
];
