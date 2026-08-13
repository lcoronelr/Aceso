// Alternative CI/CD reference implementation for teams running Jenkins.
// GitHub Actions (.github/workflows/ci.yml) is the default pipeline; the
// two are not required to run simultaneously. No credentials live in this
// file — everything sensitive comes from Jenkins credential management.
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
        DATABASE_URL = 'postgresql://acceso:acceso_ci@localhost:5432/acceso'
        REDIS_URL    = 'redis://localhost:6379'
        API_PORT     = '4000'
        APP_URL      = 'http://localhost:3000'
        API_URL      = 'http://localhost:4000'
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
                sh 'pnpm --filter @acceso/database db:migrate'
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

        stage('Docker Build') {
            steps {
                sh 'docker build -f infrastructure/docker/api.Dockerfile -t acceso-api:${GIT_COMMIT} .'
                sh 'docker build -f infrastructure/docker/web.Dockerfile -t acceso-web:${GIT_COMMIT} .'
            }
        }

        stage('Deploy Staging') {
            when { branch 'main' }
            steps {
                echo 'Push acceso-api/acceso-web images to the registry and deploy to STAGING.'
                echo 'Not implemented in Phase 1 — no staging infrastructure exists yet (see docs/deployment.md).'
            }
        }

        stage('Smoke Test') {
            when { branch 'main' }
            steps {
                echo 'Run health/readiness checks and critical E2E tests against STAGING.'
                echo 'Not implemented in Phase 1 (see docs/deployment.md).'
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
                echo 'Deploy the exact image already validated in STAGING — never rebuild for production.'
                echo 'Not implemented in Phase 1 (see docs/deployment.md).'
            }
        }

        stage('Smoke Test Production') {
            when { branch 'main' }
            steps {
                echo 'Run health/readiness checks against PRODUCTION and monitor for errors.'
                echo 'Not implemented in Phase 1 (see docs/deployment.md).'
            }
        }
    }

    post {
        always {
            echo "Build ${env.BUILD_NUMBER} finished with status: ${currentBuild.currentResult}"
        }
    }
}
