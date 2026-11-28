import { SITE_TYPES } from "~/constants/siteType"
import {
  encodeNovitaCredentials,
  parseNovitaCredentials,
} from "~/services/apiService/novita/constants"
import {
  encodeTeamorouterCredentials,
  parseTeamorouterCredentials,
} from "~/services/apiService/teamorouter/credentials"

/** Both credential fields use the same provider codec when preserving their companion. */
export const CONSOLE_API_KEY_CREDENTIAL_CODECS = {
  [SITE_TYPES.NOVITA]: {
    parse: parseNovitaCredentials,
    encode: encodeNovitaCredentials,
  },
  [SITE_TYPES.TEAMO_ROUTER]: {
    parse: parseTeamorouterCredentials,
    encode: encodeTeamorouterCredentials,
  },
} as const
