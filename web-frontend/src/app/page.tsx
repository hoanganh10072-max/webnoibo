import { redirect } from "next/navigation";
export default function Home() {
  redirect(
    process.env.NEXT_PUBLIC_KUN_NETLIFY_PREVIEW === "true"
      ? "/login"
      : "/dashboard",
  );
}
