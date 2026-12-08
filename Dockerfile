FROM node:22-alpine
WORKDIR /app
COPY . .
ENV DB=/data/vittora.db TRUST_PROXY=1
VOLUME /data
CMD ["node","--disable-warning=ExperimentalWarning","server.js"]
