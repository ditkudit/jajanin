import { categories } from '../src/domain.js'
const menus = [
  [
    'Geprek Bu Tini',
    'Dipati Ukur',
    [
      ['Ayam Geprek Sambal Bawang', 2, 18000, 4, 328, 'geprek,ayam geprek,geprek bawang'],
      ['Ayam Penyet Kremes', 2, 21000, 14, 92, 'ayam penyet'],
      ['Es Teh Manis', 4, 5000, 49, 70, 'es teh,teh manis,esteh'],
    ],
  ],
  [
    'Mie Ayam Mang Ujang',
    'Dago',
    [
      ['Mie Ayam Bakso', 1, 20000, 42, 294, 'mie ayam,mie bakso'],
      ['Mie Ayam Jamur', 1, 18000, 41, 115],
      ['Bakso Sapi Kuah', 1, 17000, 74, 98, 'bakso,bakso sapi'],
    ],
  ],
  [
    'Sate Pak Darto',
    'Lengkong',
    [
      ['Sate Ayam Madura', 2, 25000, 62, 261, 'sate ayam,sate'],
      ['Sate Ponorogo', 2, 24000, 78, 58],
      ['Soto Ayam', 6, 18000, 64, 44],
    ],
  ],
  [
    'Dapur Teh Rini',
    'Cihapit',
    [
      ['Klepon Gula Aren', 5, 12000, 58, 243, 'klepon'],
      ['Brownies Cokelat', 5, 15000, 51, 112, 'brownies'],
      ['Pisang Goreng', 3, 13000, 29, 76],
    ],
  ],
  [
    'Seblak Teh Neng',
    'Buahbatu',
    [
      ['Seblak Komplet', 3, 18000, 83, 218, 'seblak,seblak komplit'],
      ['Siomay Udang', 3, 16000, 79, 140, 'siomay'],
      ['Es Teh Serai', 4, 8000, 50, 54, 'es teh'],
    ],
  ],
  [
    'Warung Nasi Ibu Euis',
    'Sukajadi',
    [
      ['Nasi Goreng Kampung', 0, 19000, 0, 197, 'nasgor,nasi goreng'],
      ['Nasi Ayam Penyet', 0, 24000, 16, 97],
      ['Bubur Ayam Spesial', 0, 15000, 67, 83, 'bubur ayam'],
    ],
  ],
  [
    'Kedai Senja',
    'Braga',
    [
      ['Es Lemon Tea', 4, 12000, 49, 168, 'lemon tea'],
      ['Mie Goreng Aceh', 1, 24000, 23, 99, 'mie aceh'],
      ['Dimsum Kukus', 3, 21000, 87, 134, 'dimsum'],
    ],
  ],
  [
    'Nasi Campur Bli Gede',
    'Antapani',
    [
      ['Nasi Campur Bali', 0, 29000, 38, 156, 'nasi campur'],
      ['Ayam Goreng Lengkuas', 2, 22000, 17, 49],
    ],
  ],
  [
    'Bakso Mas Bagas',
    'Tebet',
    [
      ['Bakso Malang', 1, 21000, 73, 168],
      ['Mie Ayam Bangka', 1, 24000, 44, 125],
    ],
  ],
  [
    'Nasi Bu Ayu',
    'Kemang',
    [
      ['Nasi Sambal Cumi', 0, 28000, 34, 160],
      ['Nasi Ayam Kampung', 0, 27000, 16, 122],
    ],
  ],
  [
    'Kukus Hangat',
    'Cikini',
    [
      ['Dimsum Spesial', 3, 20000, 87, 152],
      ['Es Teh Serai', 4, 10000, 50, 80],
    ],
  ],
  [
    'Dapur Ambar',
    'Blok M',
    [
      ['Brownies Lumer', 5, 17000, 51, 148],
      ['Klepon Pandan', 5, 13000, 58, 62],
    ],
  ],
  [
    'Warung Cak Joko',
    'Wonokromo',
    [
      ['Ayam Penyet', 2, 18000, 13, 180],
      ['Sate Ayam', 2, 23000, 62, 97],
    ],
  ],
  [
    'Depot Bu Siti',
    'Gubeng',
    [
      ['Soto Ayam Lamongan', 6, 20000, 64, 178],
      ['Es Lemon Tea', 4, 9000, 49, 84],
    ],
  ],
  [
    'Bakmi Mas Andi',
    'Tegalsari',
    [
      ['Mie Goreng Jawa', 1, 20000, 21, 172],
      ['Mie Ayam', 1, 17000, 41, 98],
    ],
  ],
  [
    'Kudapan Sore',
    'Rungkut',
    [
      ['Siomay Udang', 3, 16000, 79, 149],
      ['Pisang Goreng', 3, 12000, 29, 101],
    ],
  ],
]
menus.push([
  'Dapur Tapis',
  'Enggal',
  [
    ['Nasi Goreng Kampung', 0, 19000, 0, 80],
    ['Es Teh Manis', 4, 6000, 49, 42],
  ],
])
const serviceList = [
  [
    'Kinclong Studio',
    'Dago',
    'Cuci Sepatu Premium',
    'Cuci sepatu',
    35000,
    'pasang',
    '2 hari',
    'Pembersihan bagian luar, dalam, dan tali. Termasuk pengeringan.',
    'shoes',
  ],
  [
    'Beresin',
    'Cihapit',
    'Bersih Rumah',
    'Kebersihan',
    90000,
    'kunjungan',
    '2 jam',
    'Sapu, pel, dan bersihkan permukaan. Alat kebersihan sudah termasuk.',
    'clean',
  ],
  [
    'Roda Siaga',
    'Lengkong',
    'Mekanik Panggilan',
    'Bengkel',
    65000,
    'kunjungan',
    '45 menit',
    'Pemeriksaan motor di lokasi pelanggan. Suku cadang dihitung terpisah.',
    'motor',
  ],
  [
    'Lipat Rapi',
    'Sukajadi',
    'Laundry Kilat',
    'Laundry',
    15000,
    'kg',
    '6 jam',
    'Cuci, kering, dan lipat untuk pakaian harian.',
    'wash',
  ],
]
export async function seed(db) {
  for (const [
    index,
    [name, area, title, category, price, unit, duration, description, image],
  ] of serviceList.entries()) {
    for (const [city, province, neighborhood] of [
      ['Bandung', 'Jawa Barat', area],
      ['Bandar Lampung', 'Lampung', ['Kedaton', 'Sukarame', 'Rajabasa', 'Enggal'][index]],
      ['Jakarta', 'Daerah Khusus Ibukota Jakarta', 'Tebet'],
      ['Surabaya', 'Jawa Timur', 'Gubeng'],
    ]) {
      const id = 'jasa-' + city + '-' + index
      await db.run(
        "INSERT INTO shops(id,name,city,province,area,example,kind,hours) VALUES(?,?,?,?,?,1,'Jasa','Senin–Sabtu, 08.00–17.00') ON CONFLICT DO NOTHING",
        id,
        name,
        city,
        province,
        neighborhood,
      )
      await db.run(
        'INSERT INTO products(id,shop,name,category,price,unit,duration,description,photo,base,keywords) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',
        id + '-1',
        id,
        title,
        category,
        price,
        unit,
        duration,
        description,
        '/services/' + image + '.svg',
        99 - index * 12,
        category,
      )
    }
  }

  for (const [index, [name, area, dishes]] of menus.entries()) {
    const store = 'contoh-' + (index + 1)
    await db.run(
      'INSERT INTO shops(id,name,city,area,example) VALUES(?,?,?,?,1) ON CONFLICT DO NOTHING',
      store,
      name,
      index < 8 ? 'Bandung' : index < 12 ? 'Jakarta' : index < 16 ? 'Surabaya' : 'Bandar Lampung',
      area,
    )
    await db.run(
      "UPDATE shops SET province=? WHERE id=? AND province=''",
      index < 8
        ? 'Jawa Barat'
        : index < 12
          ? 'Daerah Khusus Ibukota Jakarta'
          : index < 16
            ? 'Jawa Timur'
            : 'Lampung',
      store,
    )
    for (const [i, [title, category, price, file, count, keywords = '']] of dishes.entries()) {
      await db.run(
        'INSERT INTO products(id,shop,name,category,price,photo,base,keywords) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',
        store + '-' + i,
        store,
        title,
        categories[category],
        price,
        '/food/' + file + '.webp',
        count,
        keywords,
      )
    }
  }
  // Simulated city centres only. Never replace a seller's pin.
  for (const [city, lat, lng] of [
    ['Bandung', -6.9175, 107.6191],
    ['Bandar Lampung', -5.4294, 105.2625],
    ['Jakarta', -6.1754, 106.8272],
    ['Surabaya', -7.2575, 112.7521],
  ])
    await db.run(
      'UPDATE shops SET lat=?,lng=? WHERE example=1 AND city=? AND (lat IS NULL OR lng IS NULL)',
      lat,
      lng,
      city,
    )
}
