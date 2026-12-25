import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    {
      applinks: {
        details: [
          {
            appIDs: ["37M2L8BYY2.ru.pobeda.pobeda"],
            components: [{ "/": "/product/*" }, { "/": "/products/*" }],
          },
        ],
      },
    },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
