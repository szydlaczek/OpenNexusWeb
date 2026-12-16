FROM public.ecr.aws/docker/library/nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce
COPY --chmod=0444 runtime/nginx.conf /etc/nginx/nginx.conf
COPY dist/open-nexus-web/browser/ /srv/web/
RUN test -s /srv/web/main-*.js && test -s /srv/web/index.html \
    && chmod 755 /srv/web && chmod 644 /srv/web/*
USER 101:101
EXPOSE 8080
ENTRYPOINT ["nginx", "-g", "daemon off;"]
