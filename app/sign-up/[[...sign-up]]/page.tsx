import { redirect } from "next/navigation";

/** One door: /sign-in signs people in and makes new accounts, so old /sign-up links go there too. */
export default async function SignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const to = (await searchParams).redirect_url;
  redirect(typeof to === "string" ? `/sign-in?redirect_url=${encodeURIComponent(to)}` : "/sign-in");
}
