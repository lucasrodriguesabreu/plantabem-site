import Logo from './Logo.jsx'

export default function Footer() {
  const year = new Date().getFullYear()

  return (
    <footer className="footer">
      <div className="container footer__inner">
        <Logo variant="compact" />
        <p className="footer__copy">
          © {year} PlantaBem. Todos os direitos reservados.
        </p>
      </div>
    </footer>
  )
}
