/**
 * Auth service — client side, μέσω Supabase Auth (anon key).
 *
 * Το service-role key μένει ΠΑΝΤΑ server-side. Για login/register/logout ο
 * browser μιλάει στο Supabase Auth με το anon key (δημόσιο), ώστε το session
 * να ζει στον browser (persistSession) και η σελίδα account/admin να βλέπει
 * τον χρήστη. Αν το anon key δεν έχει ρυθμιστεί, τα UI δείχνουν μήνυμα.
 */
import { createClient, type Session, type User } from "@supabase/supabase-js";
import { ShopError, ERROR_CODES, userFacingMessage } from "./errors";

const anonUrl = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
const anonKey = import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined;

let cachedClient: ReturnType<typeof createClient> | null = null;

function getClient() {
  if (cachedClient) return cachedClient;
  const url = anonUrl;
  const key = anonKey;
  if (!url || !key) {
    throw new ShopError({
      domain: "auth",
      code: ERROR_CODES.AUTH_REQUIRED,
      message: "Η δημιουργία λογαριασμού δεν είναι διαθέσιμη ακόμα.",
      status: 503,
    });
  }
  cachedClient = createClient(url, key, { auth: { persistSession: true } });
  return cachedClient;
}

export interface ProfileUpdate {
  fullName?: string;
  phone?: string;
  newsletter?: boolean;
}

export const authService = {
  async register(email: string, password: string, fullName?: string) {
    try {
      const { data, error } = await getClient().auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } },
      });
      if (error) throw error;
      return { user: data.user, needsEmailConfirmation: !data.session };
    } catch (err: unknown) {
      throw mapAuthError(err);
    }
  },

  async login(email: string, password: string) {
    try {
      const { data, error } = await getClient().auth.signInWithPassword({ email, password });
      if (error) throw error;
      return { session: data.session, user: data.user };
    } catch (err: unknown) {
      throw mapAuthError(err);
    }
  },

  async logout() {
    try {
      await getClient().auth.signOut();
    } catch (err: unknown) {
      throw mapAuthError(err);
    }
  },

  async requestPasswordReset(email: string) {
    try {
      const { error } = await getClient().auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      return { ok: true };
    } catch (err: unknown) {
      throw mapAuthError(err);
    }
  },

  async updatePassword(newPassword: string) {
    try {
      const { error } = await getClient().auth.updateUser({ password: newPassword });
      if (error) throw error;
      return { ok: true };
    } catch (err: unknown) {
      throw mapAuthError(err);
    }
  },

  /**
   * Σύνδεση μέσω Google. Χρειάζεται να έχετε ενεργοποιήσει τον πάροχο Google
   * στο Supabase (Authentication → Providers) με το δικό σας Google OAuth
   * client — διαφορετικά το Supabase επιστρέφει σφάλμα "provider is not
   * enabled", που εμφανίζεται εδώ σαν φιλικό μήνυμα.
   */
  async signInWithGoogle() {
    try {
      const { error } = await getClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/account` },
      });
      if (error) throw error;
    } catch (err: unknown) {
      throw mapAuthError(err);
    }
  },

  async getSession(): Promise<Session | null> {
    try {
      const { data } = await getClient().auth.getSession();
      return data.session;
    } catch {
      return null;
    }
  },

  async getUser(): Promise<User | null> {
    const session = await this.getSession();
    return session?.user ?? null;
  },

  async updateProfile(fields: ProfileUpdate) {
    try {
      const { error } = await getClient().auth.updateUser({
        data: {
          ...(fields.fullName !== undefined ? { full_name: fields.fullName } : {}),
          ...(fields.phone !== undefined ? { phone: fields.phone } : {}),
          ...(fields.newsletter !== undefined ? { newsletter: fields.newsletter } : {}),
        },
      });
      if (error) throw error;
      return { ok: true };
    } catch (err: unknown) {
      throw mapAuthError(err);
    }
  },
};

function mapAuthError(err: unknown): ShopError {
  const msg = err instanceof Error ? err.message : String(err);
  if (/already registered|already exists/i.test(msg)) {
    return new ShopError({
      domain: "auth",
      code: ERROR_CODES.AUTH_EMAIL_TAKEN,
      message: "Αυτό το email έχει ήδη λογαριασμό.",
      status: 409,
      cause: err,
    });
  }
  if (/password.*weak|at least/i.test(msg)) {
    return new ShopError({
      domain: "auth",
      code: ERROR_CODES.AUTH_WEAK_PASSWORD,
      message: "Ο κωδικός πρέπει να έχει τουλάχιστον 6 χαρακτήρες.",
      status: 400,
      cause: err,
    });
  }
  if (/provider is not enabled|unsupported provider/i.test(msg)) {
    return new ShopError({
      domain: "auth",
      code: ERROR_CODES.AUTH_REQUIRED,
      message: "Η σύνδεση μέσω Google δεν είναι ακόμα ενεργοποιημένη για αυτό το κατάστημα.",
      status: 503,
      cause: err,
    });
  }
  if (/invalid login credentials|invalid email/i.test(msg)) {
    return new ShopError({
      domain: "auth",
      code: ERROR_CODES.AUTH_INVALID_CREDENTIALS,
      message: "Λάθος email ή κωδικός.",
      status: 401,
      cause: err,
    });
  }
  return new ShopError({
    domain: "auth",
    code: ERROR_CODES.AUTH_REQUIRED,
    message: userFacingMessage(err),
    status: 500,
    cause: err,
  });
}
