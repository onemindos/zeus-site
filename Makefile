.PHONY: validate

# Additive Strapi website candidate only; does not start the legacy Payload app.
validate:
	npm test --prefix web
	npm run build --prefix web
	gitleaks dir web --no-banner --redact
