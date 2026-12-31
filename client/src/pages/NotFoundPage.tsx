import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Any address the app doesn't have; `/`, where its link goes, opens Matchup or sign-in. */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-4">
          <p className="flex items-center gap-2 text-[15px] font-bold">
            <img src="/favicon.png" alt="" className="h-7 w-7 rounded-sm" />
            Pikachu Basketball
          </p>
          <CardTitle className="text-xl font-bold">
            <h1>This page doesn&apos;t exist</h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            The link may be old, or the address may have a typo.
          </p>
          <Button asChild className="w-full">
            <Link href="/">Go to Matchup</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
