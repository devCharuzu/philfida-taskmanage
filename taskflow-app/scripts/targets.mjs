// Public deployment identifiers only. Both bundles must target the same project in each environment.
export const website = 'https://caraga-tms.vercel.app'
export const production = 'https://uyykiioakukzcmjxglyn.supabase.co'
export const staging = 'https://xlznbtxjbnythugldcpc.supabase.co'

export function checkTarget({ release, project, origin, serverProject }) {
  const target = release ? production : staging
  if (project !== target || (serverProject !== undefined && serverProject !== target)) {
    throw Error('TaskFlow web, API and Android must use the same ' + (release ? 'production' : 'staging') + ' project.')
  }
  if (origin !== undefined && (release ? origin !== website : origin === website)) {
    throw Error('The TaskFlow website does not match this build target.')
  }
}
