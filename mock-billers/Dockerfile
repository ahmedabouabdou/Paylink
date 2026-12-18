FROM node:20-alpine
WORKDIR /app
COPY package.json server.js ./
EXPOSE 4001 4002 4003
HEALTHCHECK --interval=5s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:4001/health || exit 1
CMD ["node", "server.js"]