use std::net::IpAddr;

use laravel::foundation::ApplicationBuilder;
use laravel::view::minijinja::value::{Rest, Value};
use laravel::{Application, inertia, model};

use crate::http::middleware::HandleInertiaRequests;
use crate::models::User;
use crate::routes;

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<model::Users<User>>();
        })
        .with_routing(|routing, _| {
            routing
                .web(routes::web::routes)
                .api(routes::api::routes)
                .channels(routes::channels::routes)
                .routes(routes::live::routes)
                .health("/up");
        })
        .with_middleware(|middleware, config| {
            // Herd serves https://worshiptracks.test and calls the app over http on this machine.
            // Without its X-Forwarded-Proto, redirects point at http://, which the browser blocks
            // for uploads. Phones on the LAN reach the app directly, so only loopback is trusted.
            // On Laravel Cloud, naming no proxies trusts Cloud's load balancer instead.
            if !config.app.laravel_cloud {
                middleware.trust_proxies(["127.0.0.1", "::1"]);
            }
            middleware.web(|web| {
                web.append(inertia::middleware(HandleInertiaRequests));
            });
        })
        .with_views(|views, config| {
            // Vite's dev server answers only this computer. When the app listens beyond it, as
            // `npm run live` makes it for phones, pages load the build even while `npm run dev` runs.
            let host = config.server.host.parse::<IpAddr>();
            if host.is_ok_and(|host| !host.is_loopback()) {
                // An empty path is never a file, so these tags never point at the dev server.
                let build = vite::Vite::with_public_dir(config.app.public_path(""))
                    .hot_file("")
                    .watch(config.app.debug);
                views.minijinja(move |environment| {
                    let build = build.clone();
                    environment.add_function("vite", move |entries: Rest<String>| {
                        Value::from_safe_string(build.tags(entries.iter()))
                    });
                    environment.add_function("vite_react_refresh", String::new);
                });
            }
        })
}

pub fn create() -> Application {
    configure().create()
}
