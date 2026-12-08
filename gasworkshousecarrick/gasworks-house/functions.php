<?php
/**
 * Gasworks House theme setup.
 *
 * @package gasworks-house
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'GWH_VERSION', '1.9.0' );

require get_template_directory() . '/inc/defaults.php';
require get_template_directory() . '/inc/customizer.php';
require get_template_directory() . '/inc/tour.php';
require get_template_directory() . '/inc/pages.php';
require get_template_directory() . '/inc/performance.php';
require get_template_directory() . '/inc/booking/core.php';
require get_template_directory() . '/inc/booking/api.php';
require get_template_directory() . '/inc/booking/payments.php';
require get_template_directory() . '/inc/booking/mypos.php';
require get_template_directory() . '/inc/booking/automation.php';
require get_template_directory() . '/inc/booking/operations.php';
require get_template_directory() . '/inc/booking/consultant.php';
require get_template_directory() . '/inc/booking/admin.php';

/**
 * Theme mod with a sensible default.
 */
function gwh_mod( $key ) {
	$defaults = gwh_defaults();
	return get_theme_mod( $key, isset( $defaults[ $key ] ) ? $defaults[ $key ] : '' );
}

/**
 * Split a textarea theme mod into lines, optionally splitting each line on "|".
 *
 * @return array Array of strings, or arrays of trimmed parts when $split is true.
 */
function gwh_lines( $key, $split = false ) {
	$lines = preg_split( '/\r\n|\r|\n/', (string) gwh_mod( $key ) );
	$out   = array();
	foreach ( $lines as $line ) {
		$line = trim( $line );
		if ( '' === $line ) {
			continue;
		}
		$out[] = $split ? array_map( 'trim', explode( '|', $line, 2 ) ) + array( '', '' ) : $line;
	}
	return $out;
}

function gwh_setup() {
	add_theme_support( 'title-tag' );
	add_theme_support( 'post-thumbnails' );
	add_theme_support( 'custom-logo', array( 'height' => 80, 'width' => 240, 'flex-width' => true, 'flex-height' => true ) );
	add_theme_support( 'html5', array( 'search-form', 'gallery', 'caption', 'style', 'script' ) );
	add_theme_support( 'responsive-embeds' );
	register_nav_menus( array( 'primary' => __( 'Primary menu', 'gasworks-house' ) ) );
}
add_action( 'after_setup_theme', 'gwh_setup' );

function gwh_assets() {
	wp_enqueue_style( 'gwh-fonts', 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,700;9..144,900&family=Manrope:wght@400;500;700&display=swap', array(), null );
	wp_enqueue_style( 'gwh-main', get_template_directory_uri() . '/assets/css/main.css', array(), GWH_VERSION );
	$defer = array( 'in_footer' => true, 'strategy' => 'defer' );
	wp_enqueue_script( 'gwh-main', get_template_directory_uri() . '/assets/js/main.js', array(), GWH_VERSION, $defer );
	wp_enqueue_script( 'gwh-plan', get_template_directory_uri() . '/assets/js/consultant.js', array(), GWH_VERSION, $defer );
	wp_add_inline_script( 'gwh-plan', 'window.GWH_PLAN = ' . wp_json_encode( gwh_plan_config() ) . ';', 'before' );
	if ( is_front_page() || is_page_template( 'page-templates/house.php' ) ) {
		wp_enqueue_script( 'gwh-tour', get_template_directory_uri() . '/assets/js/tour.js', array(), GWH_VERSION, $defer );
	}
	if ( is_front_page() || is_page_template( 'page-templates/book.php' ) ) {
		wp_enqueue_script( 'gwh-booking', get_template_directory_uri() . '/assets/js/booking.js', array(), GWH_VERSION, $defer );
		wp_add_inline_script( 'gwh-booking', 'window.GWH_BOOKING = ' . wp_json_encode( gwh_calendar_config() ) . ';', 'before' );
	}
}
add_action( 'wp_enqueue_scripts', 'gwh_assets' );

function gwh_preconnect( $urls, $relation ) {
	if ( 'preconnect' === $relation ) {
		$urls[] = array( 'href' => 'https://fonts.gstatic.com', 'crossorigin' );
	}
	return $urls;
}
add_filter( 'wp_resource_hints', 'gwh_preconnect', 10, 2 );

/**
 * Meta description, Open Graph and structured data on the front page.
 */
function gwh_head_meta() {
	// Leave it to an SEO plugin if one is active.
	if ( defined( 'WPSEO_VERSION' ) || defined( 'RANK_MATH_VERSION' ) || defined( 'AIOSEO_VERSION' ) || defined( 'SEOPRESS_VERSION' ) ) {
		return;
	}
	$site  = get_bloginfo( 'name' );
	$desc  = gwh_mod( 'meta_description' );
	$url   = home_url( '/' );
	$title = $site;
	if ( ! is_front_page() && is_singular() ) {
		$post  = get_queried_object();
		$text  = has_excerpt( $post ) ? get_the_excerpt( $post ) : wp_strip_all_tags( strip_shortcodes( $post->post_content ) );
		$text  = trim( preg_replace( '/\s+/', ' ', $text ) );
		$desc  = $text ? wp_html_excerpt( $text, 155, '…' ) : $desc;
		$url   = get_permalink( $post );
		$title = get_the_title( $post ) . ' | ' . $site;
	} elseif ( ! is_front_page() ) {
		return;
	}
	$image = gwh_share_image();

	echo '<meta name="description" content="' . esc_attr( $desc ) . "\">\n";
	echo '<meta property="og:type" content="website">' . "\n";
	echo '<meta property="og:site_name" content="' . esc_attr( $site ) . "\">\n";
	echo '<meta property="og:locale" content="en_IE">' . "\n";
	echo '<meta property="og:title" content="' . esc_attr( $title ) . "\">\n";
	echo '<meta property="og:description" content="' . esc_attr( $desc ) . "\">\n";
	echo '<meta property="og:url" content="' . esc_url( $url ) . "\">\n";
	echo '<meta property="og:image" content="' . esc_url( $image ) . "\">\n";
	echo '<meta name="twitter:card" content="summary_large_image">' . "\n";
	if ( ! is_front_page() ) {
		return;
	}

	$schema = array(
		'@context'    => 'https://schema.org',
		'@type'       => 'LodgingBusiness',
		'name'        => $title,
		'description' => $desc,
		'url'         => home_url( '/' ),
		'hasMap'      => gwh_maps_url(),
		'logo'        => gwh_brand_url( 'logo-dark.png' ),
		'address'     => array(
			'@type'           => 'PostalAddress',
			'streetAddress'   => gwh_mod( 'address_street' ),
			'postalCode'      => gwh_mod( 'eircode' ),
			'addressLocality' => 'Carrick-on-Shannon',
			'addressRegion'   => 'Co. Roscommon',
			'addressCountry'  => 'IE',
		),
	);
	if ( gwh_mod( 'contact_phone' ) ) {
		$schema['telephone'] = substr( gwh_tel_link( gwh_mod( 'contact_phone' ) ), 4 );
	}
	if ( gwh_mod( 'contact_email' ) ) {
		$schema['email'] = gwh_mod( 'contact_email' );
	}
	$schema['image']      = $image;
	$schema['priceRange'] = '€€';
	$same                 = array_values( array_filter( array( gwh_mod( 'airbnb_url' ), gwh_mod( 'maps_listing_url' ) ) ) );
	if ( $same ) {
		$schema['sameAs'] = $same;
	}
	if ( absint( gwh_mod( 'bedrooms' ) ) ) {
		$schema['numberOfRooms'] = absint( gwh_mod( 'bedrooms' ) );
	}
	echo '<script type="application/ld+json">' . wp_json_encode( $schema, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "</script>\n";
}
add_action( 'wp_head', 'gwh_head_meta', 1 );

/**
 * Google Maps: open the listing, or get directions to it.
 */
function gwh_maps_url( $directions = false ) {
	$place = rawurlencode( gwh_mod( 'map_query' ) );
	if ( $directions ) {
		return 'https://www.google.com/maps/dir/?api=1&destination=' . $place;
	}
	// The Business Profile link opens the listing itself, with photos and reviews.
	$listing = gwh_mod( 'maps_listing_url' );
	return $listing ? $listing : 'https://www.google.com/maps/search/?api=1&query=' . $place;
}

/**
 * Address as display lines: name, street (if set), town, Eircode.
 */
function gwh_address_lines() {
	return array_values( array_filter( array(
		__( 'Gasworks House', 'gasworks-house' ),
		gwh_mod( 'address_street' ),
		__( 'Carrick-on-Shannon, Co. Roscommon', 'gasworks-house' ),
		gwh_mod( 'eircode' ),
	) ) );
}

function gwh_brand_url( $file ) {
	return get_template_directory_uri() . '/assets/brand/' . $file;
}

/**
 * Favicon and home-screen icon, unless one has been set under Customize → Site Identity.
 */
function gwh_favicons() {
	if ( has_site_icon() ) {
		return;
	}
	echo '<link rel="icon" href="' . esc_url( gwh_brand_url( 'favicon.ico' ) ) . '" sizes="any">' . "\n";
	echo '<link rel="icon" type="image/png" sizes="32x32" href="' . esc_url( gwh_brand_url( 'favicon-32.png' ) ) . '">' . "\n";
	echo '<link rel="icon" type="image/png" sizes="512x512" href="' . esc_url( gwh_brand_url( 'site-icon-512.png' ) ) . '">' . "\n";
	echo '<link rel="apple-touch-icon" href="' . esc_url( gwh_brand_url( 'apple-touch-icon.png' ) ) . '">' . "\n";
}
add_action( 'wp_head', 'gwh_favicons', 2 );
add_action( 'admin_head', 'gwh_favicons' );
add_action( 'login_head', 'gwh_favicons' );

/**
 * Your logo on the WordPress login screen.
 */
function gwh_login_logo() {
	printf(
		'<style>#login h1 a{background:url(%s) center/contain no-repeat;width:260px;height:186px;}</style>',
		esc_url( gwh_brand_url( 'logo-dark.webp' ) )
	);
}
add_action( 'login_enqueue_scripts', 'gwh_login_logo' );
add_filter( 'login_headerurl', function () {
	return home_url( '/' );
} );

/**
 * Digits-only phone number for tel: and wa.me links.
 */
function gwh_phone_digits( $phone ) {
	$digits = preg_replace( '/[^0-9+]/', '', (string) $phone );
	return $digits;
}

/**
 * International tel: link, so it works from abroad too. Irish local numbers (086 ...) become +35386...
 */
function gwh_tel_link( $phone ) {
	$digits = gwh_phone_digits( $phone );
	if ( 0 === strpos( $digits, '0' ) && 0 !== strpos( $digits, '00' ) ) {
		$digits = '+353' . substr( $digits, 1 );
	}
	return 'tel:' . $digits;
}

function gwh_whatsapp_url() {
	$num = ltrim( gwh_phone_digits( gwh_mod( 'whatsapp' ) ), '+' );
	if ( '' === $num ) {
		return '';
	}
	// Irish numbers entered in local format (087 ...) become 35387...
	if ( 0 === strpos( $num, '0' ) ) {
		$num = '353' . substr( $num, 1 );
	}
	// Start the chat with a friendly opener so guests don't face a blank message.
	return 'https://wa.me/' . $num . '?text=' . rawurlencode( __( 'Hi! I\'m interested in booking Gasworks House.', 'gasworks-house' ) );
}

/**
 * WhatsApp glyph (chat bubble with handset) for buttons.
 */
function gwh_whatsapp_icon() {
	return '<svg class="wa-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.4-.2Z"/></svg>';
}

/**
 * Hero photo: Customizer choice, otherwise the kitchen and living room with the stove lit.
 */
function gwh_hero_url( $size = 'full' ) {
	$id  = absint( gwh_mod( 'hero_image' ) );
	$url = $id ? wp_get_attachment_image_url( $id, 'small' === $size ? 'large' : 'full' ) : '';
	return $url ? $url : get_template_directory_uri() . '/assets/img/hero-' . ( 'small' === $size ? '960' : '1920' ) . '.webp';
}

/**
 * Inline CSS variables for the hero background: a full-size and a phone-size image.
 */
function gwh_hero_style() {
	return '--hero-image:url(\'' . esc_url( gwh_hero_url() ) . '\');--hero-image-sm:url(\'' . esc_url( gwh_hero_url( 'small' ) ) . '\')';
}

/** Image for link previews (Facebook, WhatsApp, iMessage): 1200×630 JPEG. */
function gwh_share_image() {
	return absint( gwh_mod( 'hero_image' ) ) ? gwh_hero_url() : get_template_directory_uri() . '/assets/img/og-image.jpg';
}

/**
 * Primary booking URL: the direct booking calendar.
 */
function gwh_book_url() {
	return '#book';
}
