import type { FieldType, UserRole } from '../types.ts';

export type NavTab =
  | 'dashboard'
  | 'registration'
  | 'recap'
  | 'judging'
  | 'matches'
  | 'standings'
  | 'documents'
  | 'certificates'
  | 'users';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin Utama',
  panitia: 'Panitia Porseni',
  lembaga: 'Lembaga MI',
  koordinator_seni: 'Koordinator Bidang Seni',
  koordinator_olahraga: 'Koordinator Bidang Olahraga',
  koordinator_bidang: 'Koordinator Olga & Seni',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  admin: 'Akses penuh seluruh fitur sistem dan pengelolaan akun pengguna.',
  panitia: 'Pendaftaran semua MI, verifikasi peserta, penilaian, pertandingan, dokumen, dan piagam.',
  lembaga: 'Pendaftaran peserta lembaga sendiri, cetak piagam peserta/juara MI, dan pantau medali.',
  koordinator_seni: 'Input nilai 2 juri khusus cabang seni, penentuan juara seni, dan Berita Acara seni.',
  koordinator_olahraga: 'Skor pertandingan, penilaian cabang olahraga terukur, dan Berita Acara olahraga.',
  koordinator_bidang: 'Input nilai juri seni & olahraga, skor pertandingan, dan Berita Acara lomba.',
};

export function getAllowedTabs(role: UserRole): NavTab[] {
  switch (role) {
    case 'admin':
      return [
        'dashboard',
        'registration',
        'recap',
        'judging',
        'matches',
        'standings',
        'documents',
        'certificates',
        'users',
      ];
    case 'panitia':
      return [
        'dashboard',
        'registration',
        'recap',
        'judging',
        'matches',
        'standings',
        'documents',
        'certificates',
      ];
    case 'lembaga':
      return ['dashboard', 'registration', 'standings', 'certificates'];
    case 'koordinator_seni':
      return ['dashboard', 'recap', 'judging', 'standings', 'documents'];
    case 'koordinator_olahraga':
      return ['dashboard', 'recap', 'judging', 'matches', 'standings', 'documents'];
    case 'koordinator_bidang':
      return ['dashboard', 'recap', 'judging', 'matches', 'standings', 'documents'];
  }
}

export function getAllowedFieldScope(role: UserRole): 'all' | FieldType {
  if (role === 'koordinator_seni') return 'seni';
  if (role === 'koordinator_olahraga') return 'olahraga';
  return 'all';
}

export function canVerifyParticipantStatus(role: UserRole): boolean {
  return role === 'admin' || role === 'panitia';
}

export function canEditCertificateTemplate(role: UserRole): boolean {
  return role === 'admin' || role === 'panitia';
}

export function canEditSkDocument(role: UserRole): boolean {
  return role === 'admin' || role === 'panitia';
}
