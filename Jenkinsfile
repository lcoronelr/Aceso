// OPTIONAL reference pipeline for teams that run Jenkins. The primary,
// documented pipeline is GitHub Actions (.github/workflows/ci.yml); keep
// the verification stages below in parity with it. Deployment is NOT done
// here: Railway deploys from `main` (docs/staging-setup.md,
// docs/deployment.md), so the stages after "Docker Build" are
// placeholders only. No credentials live in this file — everything
// sensitive comes from Jenkins credential management.
pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    environment {
        NODE_VERSION = '22'
        PNPM_VERSION = '9.15.0'
        // Same layout as ci.yml: a migration-validation database, a SEPARATE
        // database the integration tests truncate, and an e2e database that
        // scripts/verify-e2e.sh drops and recreates. Provide Postgres/Redis
        // as agent sidecars or ephemeral containers; never a shared instance.
        DATABASE_URL      = 'postgresql://acceso:acceso_ci@localhost:5432/acceso'
        TEST_DATABASE_URL = 'postgresql://acceso:acceso_ci@localhost:5432/acceso_test'
        E2E_DATABASE_URL  = 'postgresql://acceso:acceso_ci@localhost:5432/acceso_e2e'
        REDIS_URL         = 'redis://localhost:6379'
        E2E_REDIS_URL     = 'redis://localhost:6379/14'
        API_PORT          = '4000'
        APP_URL           = 'http://localhost:3000'
        API_URL           = 'http://localhost:4000'
        NEXT_PUBLIC_API_URL = 'http://localhost:4000'
        // CI-only values (not real secrets), same as ci.yml.
        SESSION_SECRET       = 'ci-only-session-secret-not-a-real-credential-000000'
        IDENTITY_HASH_SECRET = 'ci-only-identity-hash-secret-not-a-real-credential-000000'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Install') {
            steps {
                sh '''
                    corepack enable
                    corepack prepare pnpm@${PNPM_VERSION} --activate
                    pnpm install --frozen-lockfile
                    pnpm --filter @acceso/database db:generate
                '''
            }
        }

        stage('Lint') {
            steps {
                sh 'pnpm format:check'
                sh 'pnpm lint'
            }
        }

        stage('Typecheck') {
            steps {
                sh 'pnpm typecheck'
            }
        }

        stage('Test') {
            // Requires a Postgres + Redis reachable at DATABASE_URL/REDIS_URL.
            // Provide them as Jenkins service containers/sidecars, or point
            // at ephemeral instances managed by your Jenkins agent image.
            steps {
                sh 'pnpm --filter @acceso/database db:validate'
                sh 'pnpm db:migrate'
                sh 'pnpm db:migrate:test'
                sh 'pnpm test'
                sh 'pnpm test:integration'
            }
        }

        stage('Security') {
            steps {
                sh 'pnpm audit --audit-level=high'
                // Secret scanning: run gitleaks (or equivalent) here if
                // available on the Jenkins agent image.
            }
        }

        stage('Build') {
            steps {
                sh 'pnpm build'
            }
        }

        stage('E2E') {
            // Needs psql and Playwright browsers on the agent
            // (`pnpm exec playwright install --with-deps chromium webkit`).
            steps {
                sh 'pnpm verify:e2e'
            }
        }

        stage('Docker Build') {
            steps {
                sh 'docker build -f infrastructure/docker/api.Dockerfile -t acceso-api:${GIT_COMMIT} .'
                sh 'docker build -f infrastructure/docker/web.Dockerfile -t acceso-web:${GIT_COMMIT} .'
            }
        }

        stage('Deploy Staging') {
            when { branch 'main' }
            steps {
                echo 'Not used: Railway deploys main itself (docs/staging-setup.md).'
            }
        }

        stage('Smoke Test') {
            when { branch 'main' }
            steps {
                echo 'Not implemented: check /health/ready on the Railway deployment (docs/deployment.md).'
            }
        }

        stage('Approval') {
            when { branch 'main' }
            steps {
                timeout(time: 24, unit: 'HOURS') {
                    input message: 'Deploy this build to PRODUCTION?', ok: 'Deploy'
                }
            }
        }

        stage('Deploy Production') {
            when { branch 'main' }
            steps {
                echo 'Not implemented: production promotion is a Railway operation (docs/deployment.md).'
            }
        }

        stage('Smoke Test Production') {
            when { branch 'main' }
            steps {
                echo 'Not implemented (see docs/deployment.md).'
            }
        }
    }

    post {
        always {
            echo "Build ${env.BUILD_NUMBER} finished with status: ${currentBuild.currentResult}"
        }
    }
}
