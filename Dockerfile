FROM denoland/deno:alpine-2.9.2

WORKDIR /app

COPY deno.jsonc deno.lock main.ts ./
COPY src ./src

RUN deno cache main.ts

USER deno
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
	CMD deno eval "const response = await fetch('http://127.0.0.1:8000/readyz'); if (!response.ok) Deno.exit(1);"

CMD ["deno", "run", "--allow-env", "--allow-net", "main.ts", "serve"]
